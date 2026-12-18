import { authClient } from "./auth-client";
import {
  requireCheckoutUrl,
  subscriptionCheckoutRequest,
} from "./billing-checkout";

export const startWebSubscriptionCheckout = async ({
  billingPeriod,
  cancelPath,
  plan,
  successPath,
}: {
  billingPeriod: "monthly" | "yearly";
  cancelPath: string;
  plan: "creator" | "pro";
  successPath: string;
}): Promise<void> => {
  const checkout = await authClient.subscription.upgrade(
    subscriptionCheckoutRequest({
      billingPeriod,
      cancelPath,
      origin: window.location.origin,
      plan,
      successPath,
    })
  );
  window.location.assign(requireCheckoutUrl(checkout));
};
