import { Link } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { AlertTriangle, Compass, Home, LogIn, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

interface BrandedStatusPageProps {
  actions?: ReactNode;
  code?: string | null;
  description: string;
  eyebrow: string;
  icon?: ReactNode;
  title: string;
  tone?: "emerald" | "rose";
}

export const BrandedStatusPage = ({
  actions,
  code,
  description,
  eyebrow,
  icon,
  title,
  tone = "emerald",
}: BrandedStatusPageProps) => {
  const accentGlow = tone === "rose" ? "bg-rose-500/12" : "bg-emerald-500/12";
  const pillStyle =
    tone === "rose"
      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";

  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden bg-[#09090b] px-6 py-16 text-zinc-100">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/3 left-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl ${accentGlow}`}
      />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Link
            className="inline-flex items-center gap-2 transition hover:opacity-90"
            to="/"
          >
            <img
              alt="ParlayPal"
              className="h-9 w-auto object-contain"
              src="/images/logo.png"
            />
          </Link>
        </div>

        <section className="rounded-3xl border border-white/10 bg-[#101412]/95 p-8 text-center shadow-2xl shadow-black/50 backdrop-blur">
          {icon ? (
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-zinc-900/90">
              {icon}
            </div>
          ) : null}

          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-bold tracking-[0.18em] uppercase ${pillStyle}`}
          >
            {eyebrow}
          </span>

          <h1 className="mt-4 text-2xl font-black tracking-tight text-white sm:text-3xl">
            {title}
          </h1>

          <p className="mt-3 text-sm leading-6 text-zinc-400">{description}</p>

          {code ? (
            <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-950/80 px-3.5 py-2 font-mono text-xs text-zinc-300">
              <span className="text-zinc-500">CODE</span>
              <span>{code}</span>
            </div>
          ) : null}

          {actions ? (
            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              {actions}
            </div>
          ) : null}
        </section>

        <p className="mt-6 text-center text-xs text-zinc-500">
          ParlayPal · Live slip tracking &amp; hit-rate analytics
        </p>
      </div>
    </main>
  );
};

export const NotFoundPage = () => (
  <BrandedStatusPage
    actions={
      <>
        <Link
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-black shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
          to="/"
        >
          <Home className="h-4 w-4" />
          Back to Home
        </Link>
        <Link
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900/80 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white"
          to="/auth/sign-in"
        >
          <LogIn className="h-4 w-4" />
          Sign In
        </Link>
      </>
    }
    description="The page you're looking for doesn't exist or may have moved. Head back home to track your slips live."
    eyebrow="404 · Not Found"
    icon={<Compass className="h-5 w-5 text-emerald-400" />}
    title="That slip isn't on the board."
    tone="emerald"
  />
);

export const AppErrorPage = ({ error, reset }: ErrorComponentProps) => {
  const errorMessage =
    error instanceof Error && error.message.trim().length > 0
      ? error.message
      : null;

  return (
    <BrandedStatusPage
      actions={
        <>
          <button
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-black shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
            onClick={() => {
              reset();
            }}
            type="button"
          >
            <RotateCcw className="h-4 w-4" />
            Try Again
          </button>
          <Link
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900/80 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white"
            to="/"
          >
            <Home className="h-4 w-4" />
            Back to Home
          </Link>
        </>
      }
      code={import.meta.env.DEV ? errorMessage : null}
      description="Something unexpected happened while loading this screen. Try again or head back to your ParlayPal home."
      eyebrow="Something Went Wrong"
      icon={<AlertTriangle className="h-5 w-5 text-rose-400" />}
      title="We hit a timeout on that play."
      tone="rose"
    />
  );
};
