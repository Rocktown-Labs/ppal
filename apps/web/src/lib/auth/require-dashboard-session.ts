import { redirect } from "@tanstack/react-router";

import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export const requireDashboardSession = async (pathname: string) => {
  let session: Awaited<ReturnType<typeof authClient.getSession>> | null = null;
  try {
    session = await authClient.getSession();
  } catch {
    session = null;
  }
  if (!session?.data) {
    throw redirect({
      to: "/auth/sign-in",
    });
  }

  const isOnboardingPath = pathname === "/dashboard/onboarding";

  // The onboarding wizard is the first authenticated destination for a new
  // account. The profile endpoint returns a null profile until the wizard
  // creates one, so both paths can use the same guard without a race.
  let profile = null;
  try {
    const res = await api.community.getMe();
    profile = res.user?.profile ?? null;
  } catch {
    return { profile: null, session };
  }
  const hasUsername = Boolean(profile?.username?.trim());

  if (!hasUsername && !isOnboardingPath) {
    throw redirect({
      to: "/dashboard/onboarding",
    });
  }

  if (hasUsername && isOnboardingPath) {
    throw redirect({
      to: "/dashboard",
    });
  }

  return { profile, session };
};
