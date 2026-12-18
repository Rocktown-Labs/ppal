/**
 * Maps a Better Auth / Stripe subscription snapshot onto the billing
 * entitlement row. Cancelled subscriptions keep access until `periodEnd`,
 * matching the terms: cancellation takes effect at the end of the paid period.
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

export const mapStripeSubscriptionToEntitlement = (
  subscription: StripeSubscriptionSnapshot,
  now: number
): StripeEntitlementWrite | null => {
  if (!paidPlans.has(subscription.plan)) {
    return null;
  }
  const periodEnd = subscription.periodEnd?.getTime() ?? null;
  const periodStart = subscription.periodStart?.getTime() ?? null;
  const raw = subscription.status;
  let status: StripeEntitlementStatus;
  const endedAt = subscription.endedAt?.getTime() ?? null;
  if (raw === "canceled" || raw === "cancelled") {
    const endedAlready = endedAt !== null && endedAt <= now;
    const stillInPaidPeriod = periodEnd !== null && periodEnd > now;
    status = endedAlready || !stillInPaidPeriod ? "cancelled" : "active";
  } else if (raw === "unpaid" || raw === "incomplete") {
    status = "past_due";
  } else if (raw === "incomplete_expired") {
    status = "expired";
  } else if (storedStatuses.has(raw)) {
    status = raw as StripeEntitlementStatus;
  } else {
    status = "past_due";
  }
  return {
    expiresAt: periodEnd,
    periodEnd,
    periodStart,
    plan: subscription.plan as "creator" | "pro",
    status,
  };
};
