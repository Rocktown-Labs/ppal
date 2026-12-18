/**
 * Maps a Better Auth / Stripe subscription snapshot onto the billing
 * entitlement row.
 *
 * Cancelled subscriptions keep access until `periodEnd`. Stripe `past_due`
 * (invoice retry still in progress, period still open) is stored as
 * `grace_period`, the same access window RevenueCat writes for a billing
 * issue. `unpaid` and `incomplete` stay `past_due` and lock access, because
 * Stripe has exhausted retries or never collected the first payment.
 * `grace_period` is a real stored status: RevenueCat emits it directly, and
 * this mapper emits it for an open Stripe `past_due` period.
 */

export const STRIPE_WEBHOOK_PATH = "/api/auth/stripe/webhook";

export const stripeEntitlementStatuses = [
  "trialing",
  "active",
  "grace_period",
  "past_due",
  "paused",
  "cancelled",
  "expired",
] as const;

export type StripeEntitlementStatus =
  (typeof stripeEntitlementStatuses)[number];

export interface StripeSubscriptionSnapshot {
  endedAt?: Date | null;
  periodEnd?: Date | null;
  periodStart?: Date | null;
  plan: string;
  status: string;
}

export interface StripeEntitlementWrite {
  expiresAt: number | null;
  periodEnd: number | null;
  periodStart: number | null;
  plan: "creator" | "pro";
  status: StripeEntitlementStatus;
}

const paidPlans = new Set(["creator", "pro"]);

const storedStatuses = new Set<string>(stripeEntitlementStatuses);

const cancellationStatus = (
  raw: string,
  endedAt: number | null,
  periodEnd: number | null,
  now: number
): StripeEntitlementStatus | null => {
  if (raw !== "canceled" && raw !== "cancelled") {
    return null;
  }
  const endedAlready = endedAt !== null && endedAt <= now;
  const stillInPaidPeriod = periodEnd !== null && periodEnd > now;
  return endedAlready || !stillInPaidPeriod ? "cancelled" : "active";
};

const paymentStatus = (
  raw: string,
  periodEnd: number | null,
  now: number
): StripeEntitlementStatus | null => {
  if (raw === "past_due") {
    return periodEnd !== null && periodEnd > now ? "grace_period" : "past_due";
  }
  if (raw === "unpaid" || raw === "incomplete") {
    return "past_due";
  }
  if (raw === "incomplete_expired") {
    return "expired";
  }
  return null;
};

export const mapStripeSubscriptionToEntitlement = (
  subscription: StripeSubscriptionSnapshot,
  now: number
): StripeEntitlementWrite | null => {
  if (!paidPlans.has(subscription.plan)) {
    return null;
  }
  const periodEnd = subscription.periodEnd?.getTime() ?? null;
  const periodStart = subscription.periodStart?.getTime() ?? null;
  const endedAt = subscription.endedAt?.getTime() ?? null;
  const raw = subscription.status;
  let status =
    cancellationStatus(raw, endedAt, periodEnd, now) ??
    paymentStatus(raw, periodEnd, now);
  if (!status) {
    status = storedStatuses.has(raw)
      ? (raw as StripeEntitlementStatus)
      : "past_due";
  }
  return {
    expiresAt: periodEnd,
    periodEnd,
    periodStart,
    plan: subscription.plan as "creator" | "pro",
    status,
  };
};
