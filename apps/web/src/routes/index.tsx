import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import {
  Activity,
  Bell,
  ChartColumn,
  Check,
  ChevronDown,
  Layers,
  Lock,
  Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ComplianceNotice } from "@/components/compliance-notice";
import { SPORT_PAGES } from "@/data/sports";
import { getUser } from "@/functions/get-user";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  SITE_DESCRIPTION,
  SITE_OG_IMAGE_URL,
  SITE_ORIGIN,
  SITE_TITLE,
  socialMeta,
} from "@/lib/seo";

const HOW_IT_WORKS_STEPS = [
  {
    description:
      "Snap a photo or upload a screenshot of your ticket, from any sportsbook.",
    step: "01",
    title: "Upload your slip",
  },
  {
    description:
      "ParlayPal normalizes players, teams, props, and line values so nothing gets lost.",
    step: "02",
    title: "ParlayPal reads every leg",
  },
  {
    description:
      "Confirm the ticket and follow every leg. Free refreshes every 15 minutes; Pro and Creator refresh every 5 minutes.",
    step: "03",
    title: "Track it live",
  },
  {
    description:
      "Build an honest record of the players and markets you win with most.",
    step: "04",
    title: "Know your hit rate",
  },
] as const;

const FEATURES: readonly {
  description: string;
  icon: LucideIcon;
  title: string;
}[] = [
  {
    description:
      "FanDuel, DraftKings, BetMGM, PrizePicks — every bet you place, tracked in one live view.",
    icon: Layers,
    title: "Sportsbook independent",
  },
  {
    description:
      "Know your exact record whenever you pick Curry, Mahomes, or Ohtani — your history, not a guess.",
    icon: ChartColumn,
    title: "Athlete hit-rate analytics",
  },
  {
    description:
      "Progress bars refresh on a schedule — every 15 minutes on Free and every 5 minutes on Pro — so you can see 3 of 4 threes or 7 of 7.5 rebounds without refreshing.",
    icon: Activity,
    title: "Live in-game stat progress",
  },
  {
    description:
      "Get alerted the moment a leg locks in early, or when you're one leg away from a win.",
    icon: Bell,
    title: "Meaningful milestones",
  },
  {
    description:
      "Your slip screenshots stay private. Dollar stakes and account details are never stored.",
    icon: Lock,
    title: "Private and secure",
  },
  {
    description:
      "See whether you hit more consistently on 2-leg, 3-leg, or 5+ leg parlays over time.",
    icon: Target,
    title: "Ticket-size breakdowns",
  },
];

const FAQ_ITEMS = [
  {
    answer:
      "ParlayPal reads screenshots from FanDuel, DraftKings, BetMGM, PrizePicks, and other sportsbooks. It extracts straight bets, player props, and multi-leg combinations so you can review every selection before tracking.",
    question: "What sportsbooks and bet types does ParlayPal support?",
  },
  {
    answer:
      "After you confirm an uploaded slip, ParlayPal matches its teams, players, markets, and lines to live sports data. Automatic live game updates run every 15 minutes on Free and every 5 minutes on Pro and Creator. The dashboard shows progress on each leg and sends a notification when a scheduled update changes the ticket.",
    question: "How does live parlay tracking work?",
  },
  {
    answer:
      "No. ParlayPal is not a sportsbook — tracking companion only, no wagers or stakes stored. It does not accept wagers, hold funds, or store your dollar stakes. If you or someone you know has a gambling problem, call 1-800-GAMBLER.",
    question: "Is ParlayPal a sportsbook?",
  },
  {
    answer:
      "Your public scorecard includes only verified outcomes you choose to share. Uploaded slip images, account details, and private records stay private to your account.",
    question: "Can I keep my betting record private?",
  },
] as const;

const NAV_LINKS = [
  { href: "#sports", label: "Sports" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#analytics", label: "Analytics" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
] as const;

const HIT_RATES = [
  { detail: "38 tickets · 3PM props", name: "Stephen Curry", rate: 78 },
  { detail: "27 tickets · PTS/REB", name: "LeBron James", rate: 63 },
  { detail: "14 tickets · Pass yds", name: "Patrick Mahomes", rate: 71 },
  { detail: "21 tickets · MLB props", name: "Shohei Ohtani", rate: 66 },
] as const;

// Each plan carries its own accent so Pro reads green and Creator reads
// purple — solid tints only, no gradients or glow.
const PLANS = [
  {
    badge: null,
    button: "secondary",
    cadence: "forever",
    card: "border-zinc-800 bg-zinc-900/60",
    check: "text-emerald-400",
    cta: "Get started free",
    features: [
      "5 tracked tickets / month",
      "Live updates every 15 min",
      "Single historical slip upload",
      "Basic player hit rates",
      "In-app notifications",
    ],
    name: "ParlayPal Free",
    price: "$0",
    summary: "Everything you need to feel the value.",
    yearly: null,
    yearlyColor: "",
  },
  {
    badge: { className: "bg-emerald-500 text-zinc-950", label: "Most popular" },
    button: "primary",
    cadence: "month",
    card: "border-emerald-500/50 bg-emerald-500/[0.06]",
    check: "text-emerald-400",
    cta: "Get started with Pro",
    features: [
      "500 ticket uploads / month",
      "Automatic live game updates every 5 minutes",
      "Full player, team, and market analytics",
      "Streak and ticket-size insights",
      "Email game alerts and priority processing",
    ],
    name: "ParlayPal Pro",
    price: "$12.99",
    summary: "More tracking volume and the full picture.",
    yearly: "Or $99.99/year ($8.33/mo) — save 36%",
    yearlyColor: "text-emerald-400",
  },
  {
    badge: { className: "bg-purple-500 text-white", label: "For creators" },
    button: "creator",
    cadence: "month",
    card: "border-purple-500/40 bg-purple-500/[0.06]",
    check: "text-purple-400",
    cta: "Get started with Creator",
    features: [
      "1,000 ticket uploads / month",
      "Bulk historical archive imports",
      "Highest priority processing",
      "Creator profile analytics",
      "All Pro features, including 5-minute updates",
    ],
    name: "ParlayPal Creator",
    price: "$24.99",
    summary: "Bulk imports and large historical records.",
    yearly: "Or $199/year ($16.58/mo) — save 33%",
    yearlyColor: "text-purple-400",
  },
] as const;

// Shared press-feedback treatment: instant scale on pointer-down (:active),
// no text selection on long-press, no double-tap-zoom delay.
const PRESSABLE =
  "inline-flex cursor-pointer touch-manipulation items-center justify-center font-bold transition-[transform,background-color,border-color,color] duration-150 ease-out select-none active:scale-[0.97] motion-reduce:active:scale-100";
const BUTTON_STYLES = {
  creator: `${PRESSABLE} rounded-xl bg-purple-600 text-white hover:bg-purple-500 active:bg-purple-700`,
  primary: `${PRESSABLE} rounded-xl bg-emerald-500 text-zinc-950 hover:bg-emerald-400 active:bg-emerald-600`,
  secondary: `${PRESSABLE} rounded-xl border border-zinc-700 bg-zinc-800/80 text-white hover:bg-zinc-700 active:bg-zinc-700`,
} as const;
const SECTION = "scroll-mt-16 border-t border-zinc-800/80 py-16 sm:py-20";
const SECTION_TINTED = `${SECTION} bg-zinc-900/30`;
const CONTAINER = "page-gutter mx-auto max-w-7xl";

const SectionHeader = ({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) => (
  <div className="mx-auto max-w-2xl space-y-3 text-center">
    <h2 className="text-3xl leading-tight font-extrabold tracking-[-0.02em] text-balance text-white sm:text-4xl">
      {title}
    </h2>
    <p className="text-base text-pretty text-zinc-400">{children}</p>
  </div>
);

const CheckItem = ({
  children,
  color = "text-emerald-400",
}: {
  children: ReactNode;
  color?: string;
}) => (
  <li className="flex items-start gap-2.5">
    <Check aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${color}`} />
    <span>{children}</span>
  </li>
);

const WonLeg = ({ detail, name }: { detail: string; name: string }) => (
  <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 text-sm">
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
        <Check aria-hidden="true" className="size-3" strokeWidth={3} />
      </span>
      <div className="min-w-0">
        <p className="font-bold text-white">{name}</p>
        <p className="text-xs text-emerald-400">{detail}</p>
      </div>
    </div>
    <span className="font-mono text-xs font-bold text-emerald-400">WON</span>
  </div>
);

const TicketPreview = () => (
  <div className="mx-auto w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-emerald-400" />
          <h3 className="text-sm font-bold text-white">5-Leg NBA Parlay</h3>
        </div>
        <p className="mt-0.5 font-mono text-xs text-zinc-400">
          FanDuel • Live • Chase Center
        </p>
      </div>
      <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-400 tabular-nums">
        2 / 5 WON
      </span>
    </div>

    <div className="mt-4 space-y-2.5">
      <WonLeg detail="Over 3.5 3PM (hit 4)" name="Stephen Curry" />
      <WonLeg detail="20+ points (22 PTS)" name="LeBron James" />

      <div className="space-y-2 rounded-lg border border-zinc-700 bg-zinc-800/70 p-2.5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="relative flex size-2 shrink-0">
              <span className="absolute inline-flex size-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-white">LeBron James</p>
              <p className="text-xs text-zinc-400">Over 7.5 rebounds</p>
            </div>
          </div>
          <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
            7 / 7.5
          </span>
        </div>
        <div
          aria-hidden="true"
          className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900"
        >
          <div className="h-full w-[93%] rounded-full bg-emerald-500" />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-800/40 p-2.5 text-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="size-2 shrink-0 rounded-full bg-emerald-400" />
          <div className="min-w-0">
            <p className="font-bold text-white">Warriors moneyline</p>
            <p className="text-xs text-zinc-400">GSW 88 – LAL 84 (Q3)</p>
          </div>
        </div>
        <span className="font-mono text-xs font-semibold text-emerald-400">
          LIVE
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/60 bg-zinc-800/20 p-2.5 text-sm">
        <div className="min-w-0">
          <p className="font-medium text-zinc-300">
            Jayson Tatum over 24.5 PTS
          </p>
          <p className="text-xs text-zinc-500">Starts 8:00 PM</p>
        </div>
        <span className="font-mono text-[11px] text-zinc-400">SCHEDULED</span>
      </div>
    </div>

    <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3 text-xs text-zinc-400">
      <span className="font-semibold text-emerald-400">
        2 live · 1 scheduled
      </span>
      <span className="font-mono">Updates every 5–15 min</span>
    </div>
  </div>
);

const HomeComponent = () => (
  <div className="min-h-dvh bg-zinc-950 text-zinc-100 antialiased selection:bg-emerald-500 selection:text-black">
    <header className="safe-top sticky top-0 z-50 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div
        className={`${CONTAINER} flex h-16 items-center justify-between gap-4`}
      >
        <Link className="flex shrink-0 items-center" to="/">
          <img
            alt="ParlayPal"
            className="h-9 w-auto max-w-none object-contain sm:h-11"
            height={100}
            src="/images/logo.png"
            width={250}
          />
        </Link>

        <nav
          aria-label="Page sections"
          className="hidden items-center gap-7 text-sm font-medium text-zinc-400 lg:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              className="transition-colors hover:text-white"
              href={link.href}
              key={link.href}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            className={`${PRESSABLE} h-9 rounded-lg px-3 text-sm font-semibold text-zinc-300 hover:text-white`}
            to="/auth/sign-in"
          >
            Log in
          </Link>
          <Link
            className={`${BUTTON_STYLES.primary} h-9 rounded-lg px-3.5 text-sm`}
            params={{ path: "sign-up" }}
            to="/auth/$path"
          >
            Get started free
          </Link>
        </div>
      </div>
    </header>

    <main>
      {/* Hero */}
      <section className="pt-10 pb-16 sm:pt-20 sm:pb-24">
        <div
          className={`${CONTAINER} grid items-center gap-12 lg:grid-cols-12 lg:gap-8`}
        >
          <div className="space-y-6 lg:col-span-7">
            <h1 className="text-[2.5rem] leading-[1.05] font-extrabold tracking-[-0.03em] text-balance text-white sm:text-6xl">
              Never wonder if your parlay is hitting{" "}
              <span className="text-emerald-400">again.</span>
            </h1>

            <p className="max-w-xl text-base text-pretty text-zinc-400 sm:text-lg">
              Upload a slip from FanDuel, DraftKings, BetMGM, or PrizePicks.
              ParlayPal reads every leg and follows player and team progress
              with automatic live game updates every 15 minutes on Free and
              every 5 minutes on Pro.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                className={`${BUTTON_STYLES.primary} h-12 px-6 text-base`}
                params={{ path: "sign-up" }}
                to="/auth/$path"
              >
                Upload your first bet
              </Link>
              <a
                className={`${PRESSABLE} h-12 rounded-xl border border-zinc-700 bg-zinc-900/60 px-6 text-base font-semibold text-zinc-200 hover:text-white active:bg-zinc-800`}
                href="#how-it-works"
              >
                See how it works
              </a>
            </div>

            <ul className="flex flex-col gap-2 border-t border-zinc-800/80 pt-6 text-sm text-zinc-400 sm:flex-row sm:flex-wrap sm:gap-x-6">
              <CheckItem>Sportsbook independent</CheckItem>
              <CheckItem>ParlayPal-powered slip reading</CheckItem>
              <CheckItem>Pure outcome stats</CheckItem>
            </ul>
          </div>

          <div className="lg:col-span-5">
            <TicketPreview />
          </div>
        </div>
      </section>

      {/* Sportsbooks */}
      <section className="border-t border-zinc-800/80 bg-zinc-900/30 py-8">
        <div
          className={`${CONTAINER} flex flex-col items-center justify-center gap-3 text-center sm:flex-row sm:gap-8`}
        >
          <span className="text-sm text-zinc-500">
            Works with every major sportsbook
          </span>
          <p className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-sm font-bold text-zinc-200">
            <span>FanDuel</span>
            <span>DraftKings</span>
            <span>BetMGM</span>
            <span>PrizePicks</span>
            <span className="text-emerald-400">
              + any ticket you can screenshot
            </span>
          </p>
        </div>
      </section>

      {/* Sports */}
      <section className={SECTION} id="sports">
        <div className={`${CONTAINER} space-y-10`}>
          <SectionHeader title="Every sport you bet, followed live">
            From opening tip to final whistle, we track your legs across the
            sports you bet.
          </SectionHeader>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            {SPORT_PAGES.map((sport) => (
              <Link
                className="flex touch-manipulation flex-col items-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-center transition-[transform,border-color,background-color] duration-150 ease-out select-none hover:border-zinc-700 hover:bg-zinc-900 active:scale-[0.98] motion-reduce:active:scale-100"
                key={sport.slug}
                params={{ sport: sport.slug }}
                to="/sports/$sport"
              >
                <span aria-hidden="true" className="text-3xl">
                  {sport.emoji}
                </span>
                <h3 className="text-sm font-bold text-white">{sport.name}</h3>
                <p className="text-xs text-zinc-500">{sport.cardDetail}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className={SECTION} id="how-it-works">
        <div className={`${CONTAINER} space-y-10`}>
          <SectionHeader title="From screenshot to live tracking in under a minute">
            Four straightforward steps. No manual stat keeping, no switching
            between score apps.
          </SectionHeader>

          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <li
                className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6"
                key={step.step}
              >
                <span className="font-mono text-2xl font-black text-emerald-400 tabular-nums">
                  {step.step}
                </span>
                <h3 className="text-base font-bold text-white">{step.title}</h3>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Features */}
      <section className={SECTION_TINTED} id="features">
        <div className={`${CONTAINER} space-y-10`}>
          <SectionHeader title="Built around your picks, not the sportsbook's noise">
            ParlayPal tracks selections and outcomes only — never your dollar
            amounts, and never any book&apos;s agenda.
          </SectionHeader>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {FEATURES.map((feature) => (
              <div
                className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6"
                key={feature.title}
              >
                <div className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  <feature.icon aria-hidden="true" className="size-5" />
                </div>
                <h3 className="text-base font-bold text-white">
                  {feature.title}
                </h3>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Personal analytics */}
      <section className={SECTION} id="analytics">
        <div className={`${CONTAINER} grid items-center gap-12 lg:grid-cols-2`}>
          <div className="space-y-6">
            <h2 className="text-3xl leading-tight font-extrabold tracking-[-0.02em] text-balance text-white sm:text-4xl">
              Your betting record, turned into{" "}
              <span className="text-emerald-400">insight</span>
            </h2>
            <p className="max-w-lg text-base text-pretty text-zinc-400">
              Most bettors have no idea which of their picks actually win over
              time. ParlayPal keeps the score across players, teams, sports, and
              markets — so you can bet your strengths, not your hopes.
            </p>
            <ul className="max-w-md space-y-3 text-base text-zinc-300">
              <CheckItem>
                Hit rate and streaks for every player you bet on
              </CheckItem>
              <CheckItem>
                Performance by team, sport, market, and ticket size
              </CheckItem>
              <CheckItem>
                A clean history of every ticket, won or lost
              </CheckItem>
            </ul>
          </div>

          <div className="mx-auto w-full max-w-md space-y-3 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-white">Player hit rates</h3>
              <span className="font-mono text-xs text-zinc-400">
                Last 90 days
              </span>
            </div>
            {HIT_RATES.map((player) => (
              <div
                className="space-y-2 rounded-lg border border-zinc-700 bg-zinc-800/50 p-3"
                key={player.name}
              >
                <div className="flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-bold text-white">{player.name}</p>
                    <p className="text-xs text-zinc-400">{player.detail}</p>
                  </div>
                  <span className="font-mono text-base font-black text-emerald-400 tabular-nums">
                    {player.rate}%
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="h-1 w-full overflow-hidden rounded-full bg-zinc-900"
                >
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${player.rate}%` }}
                  />
                </div>
              </div>
            ))}
            <p className="pt-1 text-center text-xs text-zinc-500">
              Example data — your real hit rates appear here as you track
              tickets.
            </p>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section className={SECTION_TINTED} id="pricing">
        <div className={`${CONTAINER} space-y-12`}>
          <SectionHeader title="Start free. Upgrade when you're ready.">
            From a first slip to a complete historical archive — transparent
            pricing for every sports bettor.
          </SectionHeader>

          <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                className={`relative flex flex-col rounded-2xl border p-6 sm:p-7 ${plan.card}`}
                key={plan.name}
              >
                {plan.badge ? (
                  <span
                    className={`absolute -top-3 right-6 rounded-full px-3 py-1 text-[11px] font-black tracking-wide uppercase ${plan.badge.className}`}
                  >
                    {plan.badge.label}
                  </span>
                ) : null}

                <h3 className="text-base font-bold text-white">{plan.name}</h3>
                <p className="mt-1 text-sm text-zinc-400">{plan.summary}</p>

                <div className="mt-6">
                  <p className="flex items-baseline gap-1">
                    <span className="font-mono text-4xl font-black tracking-tight text-white tabular-nums">
                      {plan.price}
                    </span>
                    <span className="text-sm text-zinc-400">
                      /{plan.cadence}
                    </span>
                  </p>
                  {plan.yearly ? (
                    <p
                      className={`mt-1 text-sm font-semibold ${plan.yearlyColor}`}
                    >
                      {plan.yearly}
                    </p>
                  ) : null}
                </div>

                <ul className="mt-6 flex-1 space-y-3 text-sm text-zinc-300">
                  {plan.features.map((feature) => (
                    <CheckItem color={plan.check} key={feature}>
                      {feature}
                    </CheckItem>
                  ))}
                </ul>

                <Link
                  className={`${BUTTON_STYLES[plan.button]} mt-8 h-11 w-full text-sm`}
                  params={{ path: "sign-up" }}
                  to="/auth/$path"
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className={SECTION} id="faq">
        <div className="page-gutter mx-auto max-w-3xl space-y-10">
          <SectionHeader title="Questions before your first upload?">
            Clear answers about supported bets, live tracking, privacy, and what
            ParlayPal does (and does not) do.
          </SectionHeader>

          <ComplianceNotice className="text-sm leading-6 text-zinc-400" />

          <div className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/40 px-5 sm:px-6">
            {FAQ_ITEMS.map((item) => (
              <details className="group" key={item.question}>
                <summary className="flex min-h-14 cursor-pointer touch-manipulation list-none items-center justify-between gap-4 py-4 text-base font-semibold text-white select-none marker:hidden [&::-webkit-details-marker]:hidden">
                  <span>{item.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 shrink-0 text-zinc-400 transition-transform duration-200 ease-out group-open:rotate-180 group-open:text-emerald-400 motion-reduce:transition-none"
                  />
                </summary>
                <p className="pb-5 text-sm leading-relaxed text-zinc-400">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final call to action */}
      <section className="border-t border-zinc-800/80 bg-zinc-900/30 py-16 sm:py-24">
        <div className="page-gutter mx-auto max-w-4xl space-y-6 text-center">
          <h2 className="text-3xl leading-tight font-extrabold tracking-[-0.02em] text-balance text-white sm:text-5xl">
            Upload your bet. Follow every leg.{" "}
            <span className="text-emerald-400">Know when it hits.</span>
          </h2>
          <p className="mx-auto max-w-xl text-base text-pretty text-zinc-400">
            Stop checking five different apps and box scores. ParlayPal reads
            your slip, refreshes live game progress every 15 minutes on Free and
            every 5 minutes on Pro, and alerts you when a leg hits.
          </p>
          <Link
            className={`${BUTTON_STYLES.primary} h-12 w-full px-8 text-base sm:w-auto`}
            params={{ path: "sign-up" }}
            to="/auth/$path"
          >
            Get started free
          </Link>
        </div>
      </section>
    </main>

    <footer className="safe-bottom border-t border-zinc-900 bg-black pt-14">
      <div className={CONTAINER}>
        <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-4">
          <div className="space-y-4 sm:col-span-2">
            <img
              alt="ParlayPal"
              className="h-8 w-auto max-w-none object-contain"
              height={100}
              loading="lazy"
              src="/images/logo.png"
              width={250}
            />
            <p className="max-w-sm text-sm text-zinc-400">
              Your sportsbook-independent live bet companion. Upload your slip,
              follow every leg, and know the moment it hits.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
              Product
            </h3>
            <nav
              aria-label="Product"
              className="flex flex-col text-sm text-zinc-400"
            >
              {NAV_LINKS.map((link) => (
                <a
                  className="py-1.5 transition-colors hover:text-emerald-400"
                  href={link.href}
                  key={link.href}
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-zinc-500 uppercase">
              Legal & support
            </h3>
            <nav
              aria-label="Legal and support"
              className="flex flex-col text-sm text-zinc-400"
            >
              <Link
                className="py-1.5 transition-colors hover:text-emerald-400"
                to="/terms"
              >
                Terms of Service
              </Link>
              <Link
                className="py-1.5 transition-colors hover:text-emerald-400"
                to="/privacy"
              >
                Privacy Policy
              </Link>
              <a
                className="py-1.5 transition-colors hover:text-emerald-400"
                href="mailto:support@myparlaypal.com"
              >
                Contact support
              </a>
            </nav>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-zinc-900 py-6 sm:flex-row sm:items-start sm:justify-between">
          <ComplianceNotice />
          <p className="text-xs text-zinc-500">
            © {new Date().getFullYear()} MyParlayPal.com
          </p>
        </div>
      </div>
    </footer>
  </div>
);

export const Route = createFileRoute("/")({
  // The landing page is for signed-out visitors only. A signed-in member who
  // navigates (or goes back) to "/" lands in the dashboard instead; the
  // dashboard guard then routes unfinished accounts on to onboarding. getUser
  // is a server function, so this reads the session cookie on the first
  // server render as well as on client-side navigations.
  beforeLoad: async () => {
    let signedIn = false;
    try {
      const result = await getUser();
      signedIn = Boolean(result?.user);
    } catch {
      // If the session check fails, show the public page rather than an error.
      signedIn = false;
    }
    if (signedIn) {
      throw redirect({ replace: true, to: "/dashboard" });
    }
  },
  head: () => ({
    links: [{ href: `${SITE_ORIGIN}/`, rel: "canonical" }],
    meta: [
      {
        title: SITE_TITLE,
      },
      // viewport-fit=cover lets the page paint under the notch; the header,
      // gutters, and footer pad back out with env(safe-area-inset-*). Scoped
      // to this route because the other pages don't pad for safe areas yet.
      {
        content:
          "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
        name: "viewport",
      },
      { content: SITE_DESCRIPTION, name: "description" },
      ...socialMeta({
        description: SITE_DESCRIPTION,
        title: SITE_TITLE,
        url: `${SITE_ORIGIN}/`,
      }),
    ],
    scripts: [
      {
        children: serializeJsonLd({
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          applicationCategory: "SportsApplication",
          description: SITE_DESCRIPTION,
          image: SITE_OG_IMAGE_URL,
          name: "ParlayPal",
          offers: [
            {
              "@type": "Offer",
              name: "ParlayPal Free",
              price: "0",
              priceCurrency: "USD",
            },
            {
              "@type": "Offer",
              name: "ParlayPal Pro",
              price: "12.99",
              priceCurrency: "USD",
            },
            {
              "@type": "Offer",
              name: "ParlayPal Creator",
              price: "24.99",
              priceCurrency: "USD",
            },
          ],
          operatingSystem: "Web",
          url: `${SITE_ORIGIN}/`,
        }),
        type: "application/ld+json",
      },
      {
        children: serializeJsonLd({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQ_ITEMS.map((item) => ({
            "@type": "Question",
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
            name: item.question,
          })),
        }),
        type: "application/ld+json",
      },
    ],
  }),
  component: HomeComponent,
});
