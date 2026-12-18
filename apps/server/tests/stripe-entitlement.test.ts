import { describe, expect, test } from "bun:test";

import {
  mapStripeSubscriptionToEntitlement,
  STRIPE_WEBHOOK_PATH,
} from "@ppal/auth/stripe-entitlement";
import { webSubscriptionPlans } from "@ppal/contracts/billing";

describe("Stripe plan catalog", () => {
  test("Pro is $12.99 per month and Creator is $24.99 per month", () => {
    expect(webSubscriptionPlans.pro.monthlyPriceCents).toBe(1299);
    expect(webSubscriptionPlans.pro.annualPriceCents).toBe(9999);
    expect(webSubscriptionPlans.creator.monthlyPriceCents).toBe(2499);
    expect(webSubscriptionPlans.creator.annualPriceCents).toBe(19_900);
    expect(webSubscriptionPlans.pro.lookupKey).toBe("parlaypal_pro_monthly");
    expect(webSubscriptionPlans.creator.lookupKey).toBe(
      "parlaypal_creator_monthly"
    );
  });

  test("webhook signature verification is mounted on the Better Auth Stripe path", () => {
    expect(STRIPE_WEBHOOK_PATH).toBe("/api/auth/stripe/webhook");
  });
});

describe("Stripe subscription lifecycle", () => {
  const now = 1_700_000_000_000;

  test("an active Pro subscription stays active", () => {
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now + 86_400_000),
          periodStart: new Date(now - 86_400_000),
          plan: "pro",
          status: "active",
        },
        now
      )
    ).toMatchObject({ plan: "pro", status: "active" });
  });

  test("cancellation keeps access until the paid period ends", () => {
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now + 86_400_000),
          plan: "creator",
          status: "canceled",
        },
        now
      )?.status
    ).toBe("active");
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now - 1000),
          plan: "pro",
          status: "cancelled",
        },
        now
      )?.status
    ).toBe("cancelled");
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          endedAt: new Date(now - 1000),
          periodEnd: new Date(now + 86_400_000),
          plan: "pro",
          status: "canceled",
        },
        now
      )?.status
    ).toBe("cancelled");
  });

  test("an open past_due period is a grace period, then locks out", () => {
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now + 86_400_000),
          plan: "pro",
          status: "past_due",
        },
        now
      )?.status
    ).toBe("grace_period");
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now - 1000),
          plan: "pro",
          status: "past_due",
        },
        now
      )?.status
    ).toBe("past_due");
    expect(
      mapStripeSubscriptionToEntitlement(
        { periodEnd: null, plan: "creator", status: "past_due" },
        now
      )?.status
    ).toBe("past_due");
  });

  test("failed and expired checkouts do not grant access", () => {
    expect(
      mapStripeSubscriptionToEntitlement(
        { periodEnd: new Date(now + 1000), plan: "pro", status: "unpaid" },
        now
      )?.status
    ).toBe("past_due");
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: new Date(now + 1000),
          plan: "pro",
          status: "incomplete",
        },
        now
      )?.status
    ).toBe("past_due");
    expect(
      mapStripeSubscriptionToEntitlement(
        {
          periodEnd: null,
          plan: "creator",
          status: "incomplete_expired",
        },
        now
      )?.status
    ).toBe("expired");
  });

  test("unknown plans are ignored", () => {
    expect(
      mapStripeSubscriptionToEntitlement(
        { plan: "enterprise", status: "active" },
        now
      )
    ).toBeNull();
  });
});
