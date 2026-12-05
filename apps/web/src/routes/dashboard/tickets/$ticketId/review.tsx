import type {
  NotificationIntervalMinutes,
  TicketContract,
  TicketLegOperator,
} from "@ppal/contracts/tickets";
import {
  Link,
  createFileRoute,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  RefreshCw,
  Save,
  Search,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import type {
  CatalogMarket,
  CatalogParticipant,
  CatalogSportsEvent,
  ReviewTicketRequest,
} from "@/lib/api";

type EditableLeg = ReviewTicketRequest["legs"][number];

const getResolverBadge = (status: string) => {
  if (status === "resolved") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-400">
        <CheckCircle2 className="size-3.5" />
        Resolved
      </span>
    );
  }
  if (status === "ambiguous") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-amber-400">
        <AlertCircle className="size-3.5" />
        Multiple Matches
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-[11px] font-bold text-rose-400">
      <HelpCircle className="size-3.5" />
      Needs Catalog Match
    </span>
  );
};

const resolveLegStatus = (
  hasCatalogMatch: boolean,
  originalStatus?: string
): string => {
  if (hasCatalogMatch) {
    return "resolved";
  }
  if (originalStatus && originalStatus !== "resolved") {
    return originalStatus;
  }
  return "ambiguous";
};

// oxlint-disable-next-line complexity -- Review controls share the loaded ticket and draft state.
const TicketReviewComponent = () => {
  const { ticketId } = useParams({
    from: "/dashboard/tickets/$ticketId/review",
  });
  const navigate = useNavigate();

  const [ticket, setTicket] = useState<TicketContract | null>(null);
  const [legs, setLegs] = useState<EditableLeg[]>([]);
  const [notificationInterval, setNotificationInterval] =
    useState<NotificationIntervalMinutes>(10);
  const [isLoading, setIsLoading] = useState(true);
  const [isResolving, setIsResolving] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  // Accordion state: leg ids the user explicitly expanded/collapsed.
  // Untouched legs default to expanded when unresolved, collapsed when matched.
  const [toggledLegs, setToggledLegs] = useState<Record<string, boolean>>({});

  // Catalog search modal state
  const [searchModalLegIndex, setSearchModalLegIndex] = useState<number | null>(
    null
  );
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogResults, setCatalogResults] = useState<{
    events: CatalogSportsEvent[];
    markets: CatalogMarket[];
    participants: CatalogParticipant[];
  }>({ events: [], markets: [], participants: [] });
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);

  useEffect(() => {
    let active = true;

    const loadTicket = async () => {
      try {
        const res = await api.tickets.get(ticketId);
        if (!active) {
          return;
        }
        setTicket(res.ticket);
        setNotificationInterval(res.ticket.notificationIntervalMinutes);
        const mappedLegs: EditableLeg[] = res.ticket.legs.map((l) => ({
          displayDescription: l.displayDescription || l.rawDescription,
          id: l.id,
          leagueId: l.leagueId,
          marketId: l.marketId,
          operator: l.operator,
          participantId: l.participantId,
          secondaryTargetValue: l.secondaryTargetValue,
          sportId: l.sportId,
          sportsEventId: l.sportsEventId,
          subjectName: l.subjectName,
          subjectType: l.subjectType,
          targetValue: l.targetValue,
        }));
        setLegs(mappedLegs);
      } catch (error) {
        if (!active) {
          return;
        }
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load ticket for review"
        );
        if (active) {
          setIsLoading(false);
        }
        return;
      }
      if (active) {
        setIsLoading(false);
      }
    };

    loadTicket();

    return () => {
      active = false;
    };
  }, [ticketId]);

  const updateLegFields = (index: number, fields: Partial<EditableLeg>) => {
    setHasEdits(true);
    setLegs((prev) => {
      const copy = [...prev];
      const current = copy[index];
      if (!current) {
        return prev;
      }
      copy[index] = { ...current, ...fields };
      return copy;
    });
  };

  const updateLeg = <K extends keyof EditableLeg>(
    index: number,
    key: K,
    value: EditableLeg[K]
  ) => {
    setLegs((prev) => {
      const copy = [...prev];
      const current = copy[index];
      if (!current) {
        return prev;
      }
      const nextLeg = { ...current, [key]: value };
      if (key === "subjectName" || key === "subjectType") {
        nextLeg.leagueId = null;
        nextLeg.marketId = null;
        nextLeg.participantId = null;
        nextLeg.sportId = null;
        nextLeg.sportsEventId = null;
      }
      copy[index] = nextLeg;
      return copy;
    });
  };

  const catalogSearchIdRef = useRef(0);

  const handleSearchCatalog = async (query: string) => {
    setCatalogQuery(query);
    const requestId = catalogSearchIdRef.current + 1;
    catalogSearchIdRef.current = requestId;
    if (query.trim().length < 2) {
      setCatalogResults({ events: [], markets: [], participants: [] });
      setIsSearchingCatalog(false);
      return;
    }
    setIsSearchingCatalog(true);
    try {
      const res = await api.catalog.search(query);
      if (catalogSearchIdRef.current !== requestId) {
        return;
      }
      setCatalogResults(res);
      setIsSearchingCatalog(false);
    } catch {
      if (catalogSearchIdRef.current === requestId) {
        setIsSearchingCatalog(false);
      }
    }
  };

  const selectCatalogParticipant = (participant: CatalogParticipant) => {
    if (searchModalLegIndex === null) {
      return;
    }
    updateLegFields(searchModalLegIndex, {
      leagueId: participant.leagueId,
      participantId: participant.id,
      sportId: participant.sportId,
      subjectName: participant.name,
      subjectType: participant.type,
    });
    toast.success(`Matched to ${participant.name} (${participant.sportName})`);
  };

  const selectCatalogMarket = (market: CatalogMarket) => {
    if (searchModalLegIndex === null) {
      return;
    }
    updateLegFields(searchModalLegIndex, {
      marketId: market.id,
      ...(market.subjectType === "game" ? { participantId: null } : {}),
      ...(market.sportId ? { sportId: market.sportId } : {}),
      subjectType: market.subjectType,
    });
    toast.success(`Matched market: ${market.name}`);
  };

  const selectCatalogEvent = (event: CatalogSportsEvent) => {
    if (searchModalLegIndex === null) {
      return;
    }
    updateLeg(searchModalLegIndex, "sportsEventId", event.id);
    toast.success(
      `Matched event: ${event.awayName ?? "TBD"} @ ${event.homeName ?? "TBD"}`
    );
  };

  const handleRetryMatching = async () => {
    setIsResolving(true);
    try {
      const { ticket: updated } = await api.tickets.resolve(ticketId);
      if (!updated) {
        toast.error("Ticket could not be loaded");
        setIsResolving(false);
        return;
      }
      setTicket(updated);
      setLegs(
        updated.legs.map((leg) => ({
          ...leg,
          displayDescription: leg.displayDescription ?? leg.rawDescription,
        }))
      );
      toast.success(
        "Provider matching refreshed. Unpublished lineups may need another retry later."
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not refresh provider matches"
      );
    }
    setIsResolving(false);
  };

  const handleSaveCorrections = async () => {
    setIsSaving(true);
    try {
      await api.tickets.review(ticketId, {
        legs,
        notificationIntervalMinutes: notificationInterval,
      });
      setHasEdits(false);
      toast.success("Ticket legs updated successfully");
      setIsSaving(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save corrections"
      );
      setIsSaving(false);
    }
  };

  const handleConfirmAndStartTracking = async () => {
    setIsConfirming(true);
    try {
      await api.tickets.review(ticketId, {
        legs,
        notificationIntervalMinutes: notificationInterval,
      });
      await api.tickets.confirm(ticketId);
      toast.success("Slip confirmed! Live tracking is now active.");
      navigate({
        params: { ticketId },
        to: "/dashboard/tickets/$ticketId",
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to confirm ticket"
      );
      setIsConfirming(false);
    }
  };

  const renderCatalogList = () => {
    if (isSearchingCatalog) {
      return (
        <p className="py-4 text-center text-xs text-zinc-500">
          Searching catalog...
        </p>
      );
    }
    const resultCount =
      catalogResults.participants.length +
      catalogResults.markets.length +
      catalogResults.events.length;
    if (resultCount === 0) {
      return (
        <p className="py-4 text-center text-xs text-zinc-500">
          {catalogQuery
            ? "No matching athletes or teams found"
            : "Type a name to search"}
        </p>
      );
    }
    return (
      <div className="space-y-4">
        {catalogResults.participants.length > 0 ? (
          <section className="space-y-2">
            <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
              Players & teams
            </p>
            {catalogResults.participants.map((participant) => (
              <button
                key={participant.id}
                type="button"
                onClick={() => selectCatalogParticipant(participant)}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-800/50 p-3 text-left transition hover:border-emerald-500/50 hover:bg-emerald-500/10"
              >
                <div>
                  <p className="text-xs font-bold text-white">
                    {participant.name}
                  </p>
                  <p className="text-[10px] text-zinc-400">
                    {participant.sportName}
                    {participant.leagueName
                      ? ` · ${participant.leagueName}`
                      : ""}
                  </p>
                </div>
                <span className="rounded bg-zinc-700 px-2 py-0.5 font-mono text-[10px] text-zinc-300 capitalize">
                  {participant.type}
                </span>
              </button>
            ))}
          </section>
        ) : null}
        {catalogResults.markets.length > 0 ? (
          <section className="space-y-2">
            <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
              Markets
            </p>
            {catalogResults.markets.map((market) => (
              <button
                key={market.id}
                type="button"
                onClick={() => selectCatalogMarket(market)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-800/50 p-3 text-left text-xs font-bold text-white hover:border-emerald-500/50"
              >
                {market.name}
              </button>
            ))}
          </section>
        ) : null}
        {catalogResults.events.length > 0 ? (
          <section className="space-y-2">
            <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
              Events
            </p>
            {catalogResults.events.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => selectCatalogEvent(event)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-800/50 p-3 text-left hover:border-emerald-500/50"
              >
                <p className="text-xs font-bold text-white">
                  {event.awayName ?? "TBD"} @ {event.homeName ?? "TBD"}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {event.leagueName ?? "League"} ·{" "}
                  {new Date(event.startsAt).toLocaleString()}
                </p>
              </button>
            ))}
          </section>
        ) : null}
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <RefreshCw className="size-6 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-8 text-center">
        <AlertCircle className="mx-auto size-8 text-rose-400" />
        <h2 className="text-lg font-bold text-white">Ticket not found</h2>
        <Link
          to="/dashboard/tickets"
          className="inline-block rounded-xl bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-700"
        >
          Return to Tickets
        </Link>
      </div>
    );
  }

  const isAlreadyConfirmed =
    ticket.status !== "needs_review" && ticket.status !== "draft";

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      {isAlreadyConfirmed && (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-300">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-5 shrink-0 text-emerald-400" />
            <span className="text-xs font-semibold">
              This ticket is already confirmed and currently in tracking mode (
              {ticket.status}).
            </span>
          </div>
          <Link
            to="/dashboard/tickets/$ticketId"
            params={{ ticketId: ticket.id }}
            className="flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black transition hover:bg-emerald-400"
          >
            <span>View Live Slip</span>
            <ChevronRight className="size-3.5" />
          </Link>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-[11px] font-bold tracking-[0.2em] text-emerald-400 uppercase">
            Extraction Review
          </span>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
            Verify Ticket Legs
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Review AI&apos;s extraction from your slip. Confirm players,
            markets, and targets before live game tracking begins.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveCorrections}
            disabled={isSaving || isConfirming}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
          >
            <Save className="size-3.5" />
            <span>{isSaving ? "Saving..." : "Save Draft"}</span>
          </button>
        </div>
      </div>

      {/* Ticket Meta Summary Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 font-mono text-xs font-bold text-emerald-400">
            {ticket.sourceName?.slice(0, 2).toUpperCase() || "SL"}
          </div>
          <div>
            <p className="text-xs font-bold text-white">
              {ticket.sourceName || "Parlay Slip"}
            </p>
            <p className="font-mono text-[10px] text-zinc-400 uppercase">
              {ticket.ticketType} · {ticket.ingestionMode} mode
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-zinc-400">
            {legs.length} Total Legs
          </span>
        </div>
      </div>

      <fieldset className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
        <legend className="px-1 text-xs font-bold text-white">
          Live update interval
        </legend>
        <p className="mb-3 text-[11px] text-zinc-400">
          We’ll combine every player, team, and score change into one ticket
          update at this cadence.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {([5, 10, 15] as const).map((minutes) => (
            <button
              key={minutes}
              type="button"
              aria-pressed={notificationInterval === minutes}
              onClick={() => setNotificationInterval(minutes)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                notificationInterval === minutes
                  ? "border-emerald-400 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:border-zinc-600"
              }`}
            >
              Every {minutes} min
            </button>
          ))}
        </div>
      </fieldset>

      {/* Legs List */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-400">
          <span className="font-bold text-white">
            {
              legs.filter(
                (leg) =>
                  leg.marketId &&
                  leg.sportsEventId &&
                  (leg.subjectType === "game" || leg.participantId)
              ).length
            }
          </span>{" "}
          of {legs.length} legs matched
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() =>
              setToggledLegs(
                Object.fromEntries(legs.map((leg) => [leg.id, true]))
              )
            }
            className="cursor-pointer text-[11px] font-semibold text-zinc-400 transition hover:text-white"
          >
            Expand all
          </button>
          <span className="text-zinc-700">·</span>
          <button
            type="button"
            onClick={() =>
              setToggledLegs(
                Object.fromEntries(legs.map((leg) => [leg.id, false]))
              )
            }
            className="cursor-pointer text-[11px] font-semibold text-zinc-400 transition hover:text-white"
          >
            Collapse all
          </button>
        </div>
      </div>
      <div className="space-y-3">
        {legs.map((leg, index) => {
          const originalLeg = ticket.legs.find((l) => l.id === leg.id);
          const hasCatalogMatch = Boolean(
            leg.marketId &&
            leg.sportsEventId &&
            (leg.subjectType === "game" || leg.participantId)
          );
          const resolverStatus = resolveLegStatus(
            hasCatalogMatch,
            originalLeg?.resolverStatus
          );
          const subjectMatched = Boolean(
            leg.participantId || leg.subjectType === "game"
          );
          const matchCount = [
            subjectMatched,
            Boolean(leg.marketId),
            Boolean(leg.sportsEventId),
          ].filter(Boolean).length;
          const isExpanded = toggledLegs[leg.id] ?? !hasCatalogMatch;

          return (
            <div
              key={leg.id}
              className={`overflow-hidden rounded-2xl border bg-zinc-900/60 transition ${isExpanded ? "border-zinc-700" : "border-zinc-800/90 hover:border-zinc-700"}`}
            >
              <div className="flex items-center gap-2 p-3 sm:p-4">
                <button
                  type="button"
                  onClick={() =>
                    setToggledLegs((prev) => ({
                      ...prev,
                      [leg.id]: !isExpanded,
                    }))
                  }
                  aria-expanded={isExpanded}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 font-mono text-xs font-bold text-zinc-300">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-white">
                      {leg.subjectName || "Untitled leg"}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-500">
                      {getResolverBadge(resolverStatus)}
                      <span aria-label={`${matchCount} of 3 fields matched`}>
                        {matchCount}/3 matched
                      </span>
                    </span>
                  </span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-zinc-500 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSearchModalLegIndex(index);
                    setCatalogQuery(leg.subjectName);
                    handleSearchCatalog(leg.subjectName);
                  }}
                  className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-400"
                >
                  <Search className="size-3" />
                  <span className="hidden sm:inline">Search Catalog</span>
                  <span className="sm:hidden">Match</span>
                </button>
              </div>

              {isExpanded ? (
                <div className="space-y-3 border-t border-zinc-800/80 p-4 sm:p-5">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`subject-${leg.id}`}
                        className="block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                      >
                        Subject Name (Player / Team)
                      </label>
                      <input
                        id={`subject-${leg.id}`}
                        type="text"
                        value={leg.subjectName}
                        onChange={(e) =>
                          updateLeg(index, "subjectName", e.target.value)
                        }
                        className="mt-1.5 h-9 w-full rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`type-${leg.id}`}
                        className="block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                      >
                        Type
                      </label>
                      <select
                        id={`type-${leg.id}`}
                        value={leg.subjectType}
                        onChange={(e) =>
                          updateLeg(
                            index,
                            "subjectType",
                            e.target.value as "player" | "team" | "game"
                          )
                        }
                        className="mt-1.5 h-9 w-full rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 text-xs text-white outline-none focus:border-emerald-400"
                      >
                        <option value="player">Player</option>
                        <option value="team">Team</option>
                        <option value="game">Game</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={`operator-${leg.id}`}
                        className="block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                      >
                        Condition
                      </label>
                      <select
                        id={`operator-${leg.id}`}
                        value={leg.operator}
                        onChange={(e) =>
                          updateLeg(
                            index,
                            "operator",
                            e.target.value as TicketLegOperator
                          )
                        }
                        className="mt-1.5 h-9 w-full rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 text-xs text-white capitalize outline-none focus:border-emerald-400"
                      >
                        <option value="over">Over</option>
                        <option value="under">Under</option>
                        <option value="gte">At Least (GTE)</option>
                        <option value="lte">At Most (LTE)</option>
                        <option value="equals">Equals</option>
                        <option value="moneyline">Moneyline</option>
                        <option value="spread">Spread</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                        <option value="custom">Custom</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={`target-${leg.id}`}
                        className="block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                      >
                        Target Stat
                      </label>
                      <input
                        id={`target-${leg.id}`}
                        type="number"
                        step="0.5"
                        value={leg.targetValue ?? ""}
                        onChange={(e) =>
                          updateLeg(
                            index,
                            "targetValue",
                            e.target.value === ""
                              ? null
                              : Number(e.target.value)
                          )
                        }
                        placeholder="e.g. 24.5"
                        className="mt-1.5 h-9 w-full rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label
                        htmlFor={`desc-${leg.id}`}
                        className="block text-[10px] font-bold tracking-wider text-zinc-400 uppercase"
                      >
                        Display Description
                      </label>
                      <input
                        id={`desc-${leg.id}`}
                        type="text"
                        value={leg.displayDescription}
                        onChange={(e) =>
                          updateLeg(index, "displayDescription", e.target.value)
                        }
                        className="mt-1.5 h-9 w-full rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Catalog Search Modal */}
      {searchModalLegIndex !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Search Sports Catalog
              </h3>
              <button
                type="button"
                onClick={() => setSearchModalLegIndex(null)}
                className="text-zinc-500 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="relative">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={catalogQuery}
                onChange={(e) => handleSearchCatalog(e.target.value)}
                placeholder="Search NBA, NFL players and teams..."
                className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-800 pr-3 pl-9 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
                autoFocus
              />
            </div>

            <p className="text-[11px] text-zinc-400">
              Match the subject, then search again for its market and event. All
              required fields are saved to this leg.
            </p>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {renderCatalogList()}
            </div>
            <button
              type="button"
              onClick={() => setSearchModalLegIndex(null)}
              className="w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-black"
            >
              Done matching leg
            </button>
          </div>
        </div>
      )}

      {/* Confirmation CTA Footer */}
      <div className="sticky bottom-0 -mx-2 border-t border-zinc-800 bg-zinc-950/90 px-2 py-3 backdrop-blur sm:-mx-4 sm:px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {legs.some(
            (leg) =>
              !leg.marketId ||
              !leg.sportsEventId ||
              (leg.subjectType !== "game" && !leg.participantId)
          ) ? (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-300">
              <AlertCircle className="size-3.5 shrink-0" />
              Match every leg before starting live tracking — or save and finish
              later.
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
              <CheckCircle2 className="size-3.5 shrink-0" />
              Every leg is matched and ready.
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRetryMatching}
              disabled={isResolving || isSaving || isConfirming || hasEdits}
              title={
                hasEdits
                  ? "Save corrections before retrying provider matching"
                  : "Fetch available provider lineups and retry unresolved legs"
              }
              className="rounded-xl border border-zinc-700 px-4 py-2.5 text-xs text-zinc-300 disabled:opacity-50"
            >
              {isResolving ? "Matching…" : "Retry provider matching"}
            </button>
            <Link
              to="/dashboard/tickets"
              className="rounded-xl border border-zinc-700 bg-zinc-800/60 px-4 py-2.5 text-xs font-semibold text-zinc-300 transition hover:border-zinc-600 hover:text-white"
            >
              Cancel
            </Link>

            <button
              type="button"
              onClick={handleConfirmAndStartTracking}
              disabled={
                isConfirming ||
                isSaving ||
                isResolving ||
                legs.length === 0 ||
                legs.some(
                  (leg) =>
                    !leg.marketId ||
                    !leg.sportsEventId ||
                    (leg.subjectType !== "game" && !leg.participantId)
                )
              }
              className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-black shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Zap className="size-4" />
              <span>
                {isConfirming
                  ? "Activating Tracking..."
                  : "Confirm & Start Live Tracking"}
              </span>
              <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const Route = createFileRoute("/dashboard/tickets/$ticketId/review")({
  component: TicketReviewComponent,
});
