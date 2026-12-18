export const subscriptionCheckoutRequest = ({
  billingPeriod,
  cancelPath,
  origin,
  plan,
  successPath,
}: {
  billingPeriod: "monthly" | "yearly";
  cancelPath: string;
  origin: string;
  plan: "creator" | "pro";
  successPath: string;
}) =>
  ({
    annual: billingPeriod === "yearly",
    cancelUrl: `${origin}${cancelPath}`,
    disableRedirect: true,
    plan,
    successUrl: `${origin}${successPath}`,
  }) as const;

export const requireCheckoutUrl = (result: {
  data?: { url?: string | null } | null;
  error?: { message?: string | null } | null;
}): string => {
  if (result.error) {
    throw new Error(result.error.message ?? "Checkout could not be started");
  }
  const checkoutUrl = result.data?.url;
  if (!checkoutUrl) {
    throw new Error("Stripe did not return a checkout URL");
  }
  return checkoutUrl;
};
