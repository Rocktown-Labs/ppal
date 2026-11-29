import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { AlertTriangle, Home, LogIn, Mail } from "lucide-react";

import { BrandedStatusPage } from "@/components/branded-status-page";
import { noIndexMeta } from "@/lib/seo";

const AUTH_ERROR_COPY: Record<string, { description: string; title: string }> =
  {
    access_denied: {
      description:
        "You cancelled the sign-in request with the provider. You can try again anytime or sign in with your email.",
      title: "Sign-in was cancelled.",
    },
    account_not_linked: {
      description:
        "An account with this email already exists using a different sign-in method. Sign in with your original method first.",
      title: "Email already in use.",
    },
    invalid_callback_request: {
      description:
        "Your sign-in link expired or was opened in a different browser. Start a fresh sign-in from ParlayPal.",
      title: "That sign-in session expired.",
    },
    signup_disabled: {
      description:
        "New sign-ups with this provider are currently unavailable. Try signing in with your email instead.",
      title: "Sign-up unavailable.",
    },
    state_mismatch: {
      description:
        "Your browser session changed while signing in. Head back to the sign-in screen and try again.",
      title: "Sign-in session mismatch.",
    },
    unable_to_create_user: {
      description:
        "We couldn't finish creating your ParlayPal account right now. Please try again in a moment or sign up with email.",
      title: "Couldn't finish setting up your account.",
    },
  };

const DEFAULT_AUTH_ERROR = {
  description:
    "We ran into an issue completing your sign-in. Please try again or continue with your email and password.",
  title: "We couldn't sign you in.",
};

interface AuthErrorSearch {
  error?: string;
  error_description?: string;
}

const AuthErrorRouteComponent = () => {
  const { error, error_description: errorDescription } = useSearch({
    from: "/auth/error",
  });
  const normalizedCode = error?.trim().toLowerCase() || null;
  const copy =
    (normalizedCode ? AUTH_ERROR_COPY[normalizedCode] : undefined) ??
    DEFAULT_AUTH_ERROR;
  const description =
    normalizedCode && AUTH_ERROR_COPY[normalizedCode]
      ? copy.description
      : errorDescription?.trim() || copy.description;

  return (
    <BrandedStatusPage
      actions={
        <>
          <Link
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-black shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
            to="/auth/sign-in"
          >
            <LogIn className="h-4 w-4" />
            Try Again
          </Link>
          <Link
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900/80 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white"
            params={{ path: "sign-up" }}
            to="/auth/$path"
          >
            <Mail className="h-4 w-4" />
            Use Email
          </Link>
          <Link
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900/50 px-4 py-2.5 text-sm font-semibold text-zinc-400 transition hover:text-white"
            to="/"
          >
            <Home className="h-4 w-4" />
            Home
          </Link>
        </>
      }
      code={normalizedCode}
      description={description}
      eyebrow="Authentication Error"
      icon={<AlertTriangle className="h-5 w-5 text-rose-400" />}
      title={copy.title}
      tone="rose"
    />
  );
};

export const Route = createFileRoute("/auth/error")({
  component: AuthErrorRouteComponent,
  head: () => ({
    meta: [{ title: "Sign-In Error | ParlayPal" }, noIndexMeta],
  }),
  validateSearch: (search: Record<string, unknown>): AuthErrorSearch => ({
    error: typeof search.error === "string" ? search.error : undefined,
    error_description:
      typeof search.error_description === "string"
        ? search.error_description
        : undefined,
  }),
});
