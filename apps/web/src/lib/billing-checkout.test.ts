import { describe, expect, test } from "bun:test";

import {
  requireCheckoutUrl,
  subscriptionCheckoutRequest,
} from "./billing-checkout";

describe("Stripe checkout requests", () => {
  test("Pro monthly checkout does not request the annual price", () => {
    expect(
      subscriptionCheckoutRequest({
        billingPeriod: "monthly",
        cancelPath: "/dashboard/settings",
        origin: "https://myparlaypal.com",
        plan: "pro",
        successPath: "/dashboard/settings?upgraded=1",
      })
    ).toEqual({
      annual: false,
      cancelUrl: "https://myparlaypal.com/dashboard/settings",
      disableRedirect: true,
      plan: "pro",
      successUrl: "https://myparlaypal.com/dashboard/settings?upgraded=1",
    });
  });

  test("Creator yearly checkout asks Better Auth for the annual price", () => {
    expect(
      subscriptionCheckoutRequest({
        billingPeriod: "yearly",
        cancelPath: "/dashboard/settings",
        origin: "https://myparlaypal.com",
        plan: "creator",
        successPath: "/dashboard/settings",
      }).annual
    ).toBe(true);
  });

  test("checkout fails closed when Stripe does not return a URL", () => {
    expect(
      requireCheckoutUrl({
        data: { url: "https://checkout.stripe.com/c/pay_123" },
      })
    ).toBe("https://checkout.stripe.com/c/pay_123");
    expect(() => requireCheckoutUrl({ data: { url: null } })).toThrow(
      "Stripe did not return a checkout URL"
    );
    expect(() =>
      requireCheckoutUrl({ error: { message: "Price is not configured" } })
    ).toThrow("Price is not configured");
  });
});
