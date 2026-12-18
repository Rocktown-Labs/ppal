import type { SqlDatabase } from "@ppal/db";
import { z } from "zod";

import type { StripeEntitlementStatus } from "./stripe-entitlement";
import { stripeEntitlementStatuses } from "./stripe-entitlement";

/**
 * Better Auth's Stripe plugin logs callback errors and still returns HTTP 200,
 * so Stripe will not redeliver the event. The receipt stores this replay
 * payload, and the scheduled reaper applies it when the row is `failed` or
 * has been `processing` longer than the stale window.
 */
export const STRIPE_RECEIPT_STALE_MS = 5 * 60 * 1000;

const stripeReceiptReplaySchema = z.object({
  effectiveAt: z.number().int(),
  error: z.string().optional(),
  expiresAt: z.number().int().nullable(),
  periodEnd: z.number().int().nullable(),
  periodStart: z.number().int().nullable(),
  plan: z.enum(["creator", "pro"]),
  providerReference: z.string().min(1),
  status: z.enum(stripeEntitlementStatuses),
  userId: z.string().min(1),
  v: z.literal(1),
});

export interface StripeEntitlementReplay {
  effectiveAt: number;
  expiresAt: number | null;
  periodEnd: number | null;
  periodStart: number | null;
  plan: "creator" | "pro";
  providerReference: string;
  status: StripeEntitlementStatus;
  userId: string;
}

export const encodeStripeReceiptReplay = (
  replay: StripeEntitlementReplay
): string =>
  JSON.stringify({
    effectiveAt: replay.effectiveAt,
    expiresAt: replay.expiresAt,
    periodEnd: replay.periodEnd,
    periodStart: replay.periodStart,
    plan: replay.plan,
    providerReference: replay.providerReference,
    status: replay.status,
    userId: replay.userId,
    v: 1,
  } satisfies z.input<typeof stripeReceiptReplaySchema>);

export const decodeStripeReceiptReplay = (
  raw: string | null
): StripeEntitlementReplay | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed = stripeReceiptReplaySchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return null;
    }
    return {
      effectiveAt: parsed.data.effectiveAt,
      expiresAt: parsed.data.expiresAt,
      periodEnd: parsed.data.periodEnd,
      periodStart: parsed.data.periodStart,
      plan: parsed.data.plan,
      providerReference: parsed.data.providerReference,
      status: parsed.data.status,
      userId: parsed.data.userId,
    };
  } catch {
    return null;
  }
};

export const annotateStripeReceiptFailure = (
  replayJson: string,
  message: string
): string => {
  const replay = decodeStripeReceiptReplay(replayJson);
  if (!replay) {
    return message.slice(0, 1000);
  }
  return JSON.stringify({
    ...replay,
    error: message.slice(0, 300),
    v: 1,
  });
};

export const stripeReceiptNeedsRecovery = ({
  createdAt,
  now,
  status,
}: {
  createdAt: number;
  now: number;
  status: string;
}): boolean =>
  status === "failed" ||
  (status === "processing" && createdAt < now - STRIPE_RECEIPT_STALE_MS);

interface StripeReceiptRow {
  created_at: number;
  error_message: string | null;
  id: string;
  provider_event_id: string;
  status: string;
}

const upsertStripeEntitlement = (
  db: SqlDatabase,
  replay: StripeEntitlementReplay,
  now: number
) =>
  db
    .prepare(
      `INSERT INTO billing_entitlements (
      created_at, current_period_end, current_period_start, effective_at, expires_at,
      id, plan, provider_reference, source, status, updated_at, user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stripe', ?, ?, ?)
    ON CONFLICT(source, provider_reference) DO UPDATE SET
      current_period_end = excluded.current_period_end,
      current_period_start = excluded.current_period_start,
      effective_at = excluded.effective_at,
      expires_at = excluded.expires_at,
      plan = excluded.plan,
      status = excluded.status,
      updated_at = excluded.updated_at,
      user_id = excluded.user_id
    WHERE excluded.effective_at >= billing_entitlements.effective_at`
    )
    .bind(
      now,
      replay.periodEnd,
      replay.periodStart ?? now,
      replay.effectiveAt,
      replay.expiresAt,
      `stripe:${replay.providerReference}`,
      replay.plan,
      replay.providerReference,
      replay.status,
      now,
      replay.userId
    );

/**
 * Apply entitlement writes that Stripe will not send again. Each row is
 * claimed before the upsert so a concurrent cron does not apply it twice.
 */
export const recoverStripeWebhookReceipts = async (
  db: SqlDatabase,
  now: number
): Promise<number> => {
  const due = await db
    .prepare(
      `SELECT created_at, error_message, id, provider_event_id, status
     FROM webhook_receipts
     WHERE provider = 'stripe'
       AND (status = 'failed' OR (status = 'processing' AND created_at < ?))
     ORDER BY created_at
     LIMIT 50`
    )
    .bind(now - STRIPE_RECEIPT_STALE_MS)
    .all<StripeReceiptRow>();
  let recovered = 0;
  for (const row of due.results) {
    if (
      !stripeReceiptNeedsRecovery({
        createdAt: row.created_at,
        now,
        status: row.status,
      })
    ) {
      continue;
    }
    const replay = decodeStripeReceiptReplay(row.error_message);
    if (!replay) {
      if (row.status === "processing") {
        // oxlint-disable-next-line no-await-in-loop -- Claim one receipt before the next so a crash cannot double-apply.
        await db
          .prepare(
            "UPDATE webhook_receipts SET error_message = ?, status = 'failed' WHERE id = ? AND status = 'processing'"
          )
          .bind("Stripe receipt has no replay payload", row.id)
          .run();
      }
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- Receipts are recovered one at a time so a failure stays on that event.
    const claim = await db
      .prepare(
        `UPDATE webhook_receipts
       SET created_at = ?, status = 'processing'
       WHERE id = ? AND status = ?`
      )
      .bind(now, row.id, row.status)
      .run();
    if (claim.meta.changes === 0) {
      continue;
    }
    try {
      // oxlint-disable-next-line no-await-in-loop -- The entitlement write must finish before the receipt is marked processed.
      await upsertStripeEntitlement(db, replay, now).run();
      // oxlint-disable-next-line no-await-in-loop -- Mark this receipt processed before starting the next one.
      await db
        .prepare(
          `UPDATE webhook_receipts
         SET error_message = NULL, processed_at = ?, status = 'processed'
         WHERE id = ?`
        )
        .bind(now, row.id)
        .run();
      recovered += 1;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown recovery error";
      console.error(
        JSON.stringify({
          event: "stripe.receipt_replay_failed",
          message: message.slice(0, 300),
          providerEventId: row.provider_event_id,
        })
      );
      // oxlint-disable-next-line no-await-in-loop -- Persist the failure on this receipt before continuing.
      await db
        .prepare(
          "UPDATE webhook_receipts SET error_message = ?, status = 'failed' WHERE id = ?"
        )
        .bind(
          annotateStripeReceiptFailure(row.error_message ?? "", message),
          row.id
        )
        .run();
    }
  }
  return recovered;
};

export const writeStripeEntitlementFromReplay = (
  db: SqlDatabase,
  replay: StripeEntitlementReplay,
  now: number
) => upsertStripeEntitlement(db, replay, now);
