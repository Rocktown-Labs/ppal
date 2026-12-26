import { describe, expect, test } from "bun:test";

import {
  annotateStripeReceiptFailure,
  decodeStripeReceiptReplay,
  encodeStripeReceiptReplay,
  recoverStripeWebhookReceipts,
  STRIPE_RECEIPT_STALE_MS,
  stripeReceiptNeedsRecovery,
} from "@ppal/auth/stripe-receipt";
import type { SqlDatabase, SqlPreparedStatement } from "@ppal/db";

const replay = {
  effectiveAt: 1_700_000_000_000,
  expiresAt: 1_700_086_400_000,
  periodEnd: 1_700_086_400_000,
  periodStart: 1_699_900_000_000,
  plan: "pro" as const,
  providerReference: "sub_123",
  status: "active" as const,
  userId: "user-1",
};

describe("Stripe receipt replay", () => {
  test("round-trips a replay and keeps it readable after a failure note", () => {
    const encoded = encodeStripeReceiptReplay(replay);
    expect(decodeStripeReceiptReplay(encoded)).toEqual(replay);
    const noted = annotateStripeReceiptFailure(encoded, "database unavailable");
    expect(decodeStripeReceiptReplay(noted)).toEqual(replay);
    expect(noted).toContain("database unavailable");
  });

  test("ignores receipts that are not replay JSON", () => {
    expect(decodeStripeReceiptReplay("database unavailable")).toBeNull();
    expect(decodeStripeReceiptReplay(null)).toBeNull();
  });

  test("recovers failed receipts and stale processing receipts only", () => {
    const now = 1_000_000;
    expect(
      stripeReceiptNeedsRecovery({
        createdAt: now,
        now,
        status: "failed",
      })
    ).toBe(true);
    expect(
      stripeReceiptNeedsRecovery({
        createdAt: now - STRIPE_RECEIPT_STALE_MS - 1,
        now,
        status: "processing",
      })
    ).toBe(true);
    expect(
      stripeReceiptNeedsRecovery({
        createdAt: now - 1000,
        now,
        status: "processing",
      })
    ).toBe(false);
    expect(
      stripeReceiptNeedsRecovery({
        createdAt: 0,
        now,
        status: "processed",
      })
    ).toBe(false);
  });
});

const statementFor = (handlers: {
  all?: () => Promise<{
    meta: { changes: number };
    results: unknown[];
    success: boolean;
  }>;
  run?: () => Promise<{
    meta: { changes: number };
    results: unknown[];
    success: boolean;
  }>;
}): SqlPreparedStatement => {
  const statement = {
    all:
      handlers.all ??
      (() =>
        Promise.resolve({ meta: { changes: 0 }, results: [], success: true })),
    bind: () => statement,
    first: () => Promise.resolve(null),
    run:
      handlers.run ??
      (() =>
        Promise.resolve({ meta: { changes: 1 }, results: [], success: true })),
  };
  return statement as unknown as SqlPreparedStatement;
};

describe("Stripe receipt reaper", () => {
  test("writes the entitlement from a failed replay and marks the receipt processed", async () => {
    const statements: string[] = [];
    const receipt = {
      created_at: 1,
      error_message: encodeStripeReceiptReplay(replay),
      id: "receipt-1",
      provider_event_id: "evt_1",
      status: "failed",
    };
    const db = {
      batch: () => Promise.resolve([]),
      prepare: (sql: string) =>
        statementFor({
          all: () =>
            Promise.resolve({
              meta: { changes: 0 },
              results: sql.includes("FROM webhook_receipts") ? [receipt] : [],
              success: true,
            }),
          run: () => {
            statements.push(sql);
            return Promise.resolve({
              meta: { changes: 1 },
              results: [],
              success: true,
            });
          },
        }),
    } as unknown as SqlDatabase;

    const recovered = await recoverStripeWebhookReceipts(db, 2_000_000);
    expect(recovered).toBe(1);
    expect(statements.some((sql) => sql.includes("billing_entitlements"))).toBe(
      true
    );
    expect(statements.some((sql) => sql.includes("status = 'processed'"))).toBe(
      true
    );
  });

  test("fails a stale processing receipt that has no replay instead of retrying forever", async () => {
    const updates: string[] = [];
    const db = {
      batch: () => Promise.resolve([]),
      prepare: (sql: string) =>
        statementFor({
          all: () =>
            Promise.resolve({
              meta: { changes: 0 },
              results: [
                {
                  created_at: 1,
                  error_message: "old plain error",
                  id: "receipt-2",
                  provider_event_id: "evt_2",
                  status: "processing",
                },
              ],
              success: true,
            }),
          run: () => {
            updates.push(sql);
            return Promise.resolve({
              meta: { changes: 1 },
              results: [],
              success: true,
            });
          },
        }),
    } as unknown as SqlDatabase;

    const recovered = await recoverStripeWebhookReceipts(
      db,
      STRIPE_RECEIPT_STALE_MS + 10_000
    );
    expect(recovered).toBe(0);
    expect(updates.some((sql) => sql.includes("status = 'failed'"))).toBe(true);
    expect(updates.some((sql) => sql.includes("billing_entitlements"))).toBe(
      false
    );
  });
});
