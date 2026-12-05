/* oxlint-disable react/set-state-in-effect -- Mounting starts an external API request; the response updates directory state. */
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Lock, Plus, Search, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useCommunityDirectory } from "@/components/communities/community-directory";
import { CreateCommunityForm } from "@/components/communities/create-community-form";
import { api } from "@/lib/api";
import { noIndexMeta } from "@/lib/seo";

type Community = Awaited<
  ReturnType<typeof api.community.getPublic>
>["communities"][number];
const initialsOf = (name: string) =>
  name
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
const priceLabel = (community: Community) =>
  community.access === "paid"
    ? `$${((community.priceCents ?? 0) / 100).toFixed(2)} to join`
    : "Free to join";

const CommunityCard = ({
  community,
  joined,
  joining,
  disabled = false,
  onJoin,
}: {
  community: Community;
  joined: boolean;
  joining: boolean;
  disabled?: boolean;
  onJoin: (slug: string) => void;
}) => (
  <article className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 transition hover:border-zinc-700">
    <div className="flex items-center justify-between gap-3">
      <span className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-xs font-bold text-emerald-400">
        {initialsOf(community.name)}
      </span>
      <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
        {community.visibility === "private" && <Lock className="size-3" />}
        {joined ? "Member" : priceLabel(community)}
      </span>
    </div>
    <Link
      to="/communities/$slug"
      params={{ slug: community.slug }}
      className="mt-4 font-semibold text-white hover:text-emerald-400"
    >
      {community.name}
    </Link>
    <p className="mt-1 text-xs text-zinc-500">
      by @{community.ownerUsername || "founder"} · {community.memberCount}{" "}
      members
    </p>
    <p className="mt-3 mb-5 line-clamp-2 flex-1 text-sm leading-relaxed text-zinc-400">
      {community.description ||
        "A home for picks, conversation, and tracking every leg together."}
    </p>
    <div className="flex items-center justify-between gap-3 border-t border-zinc-800 pt-4">
      <Link
        to="/communities/$slug"
        params={{ slug: community.slug }}
        className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400"
      >
        {joined ? "Open community" : "View community"}
        <ArrowRight className="size-3.5" />
      </Link>
      {!joined && (
        <button
          type="button"
          disabled={disabled || joining}
          onClick={() => onJoin(community.slug)}
          className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {joining && "Opening…"}
          {!joining &&
            (community.access === "paid"
              ? "Join paid community"
              : "Join community")}
        </button>
      )}
    </div>
  </article>
);

// oxlint-disable-next-line complexity -- Coordinates the loading, error, and empty states of two community lists.
const CommunitiesPage = () => {
  const mine = useCommunityDirectory();
  const [discovered, setDiscovered] = useState<Community[]>([]);
  const [loading, setLoading] = useState(true);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [joiningSlug, setJoiningSlug] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await api.community.getPublic(50);
      setDiscovered(response.communities);
      setDiscoveryError(null);
    } catch (error) {
      setDiscoveryError(
        error instanceof Error
          ? error.message
          : "Could not load community discovery"
      );
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const query = search.trim().toLowerCase();
  const matches = (community: Community) =>
    `${community.name} ${community.description ?? ""} ${community.ownerUsername ?? ""}`
      .toLowerCase()
      .includes(query);
  const joinedSlugs = new Set(
    mine.communities.map((community) => community.slug)
  );
  const joined = mine.communities.filter(matches);
  const discover = discovered.filter(
    (community) => !joinedSlugs.has(community.slug) && matches(community)
  );
  const join = async (slug: string) => {
    if (joiningSlug) {
      return;
    }
    setJoiningSlug(slug);
    try {
      const response = await api.community.join(slug);
      if ("checkoutUrl" in response && response.checkoutUrl) {
        window.location.assign(response.checkoutUrl);
        return;
      }
      await mine.refresh();
      toast.success("Joined the community");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not join community"
      );
    }
    setJoiningSlug(null);
  };
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-emerald-400 uppercase">
            Your people. Every pick.
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            Communities
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Your rooms, shared picks, and conversations — all in one place.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={showCreate}
          aria-controls="create-community"
          onClick={() => setShowCreate((value) => !value)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          <Plus className="size-4" />
          Create community
        </button>
      </header>
      {showCreate && (
        <section id="create-community" aria-label="Create a community">
          <CreateCommunityForm onClose={() => setShowCreate(false)} />
        </section>
      )}
      <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/50 px-3 py-3">
        <Search className="size-4 text-zinc-500" />
        <input
          aria-label="Search communities"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by community, creator, or description…"
          className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            className="text-xs text-emerald-400"
          >
            Clear
          </button>
        )}
      </div>
      <section aria-labelledby="your-communities-title">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2
            id="your-communities-title"
            className="text-sm font-semibold text-white"
          >
            Your communities{" "}
            <span className="ml-1 text-zinc-500">{joined.length}</span>
          </h2>
          <a
            href="#discover-communities"
            className="text-xs font-semibold text-emerald-400"
          >
            Discover communities ↓
          </a>
        </div>
        {mine.error && (
          <div role="alert" className="mb-3 text-sm text-rose-300">
            {mine.error}{" "}
            <button
              type="button"
              onClick={() => mine.refresh()}
              className="ml-2 underline"
            >
              Try again
            </button>
          </div>
        )}
        {mine.loading && mine.communities.length === 0 && (
          <output className="py-8 text-sm text-zinc-400">
            Loading your communities…
          </output>
        )}
        {joined.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {joined.map((community) => (
              <CommunityCard
                key={community.id}
                community={community}
                joined
                joining={false}
                onJoin={join}
              />
            ))}
          </div>
        )}
        {!mine.loading && joined.length === 0 && !mine.error && (
          <div className="rounded-2xl border border-dashed border-zinc-800 px-6 py-9 text-center">
            <Users className="mx-auto mb-3 size-7 text-zinc-500" />
            <h3 className="font-semibold text-white">
              {query ? "No matching communities" : "Find your first community"}
            </h3>
            <p className="mt-2 text-sm text-zinc-400">
              {query
                ? "Try another name or clear your search."
                : "Join a room below to share picks and follow the action together. Your communities will appear here and in the sidebar."}
            </p>
            <a
              href="#discover-communities"
              className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-400"
            >
              Browse communities <ArrowRight className="size-4" />
            </a>
          </div>
        )}
      </section>
      <section
        id="discover-communities"
        aria-labelledby="discover-title"
        className="scroll-mt-8 border-t border-zinc-800/70 pt-6"
      >
        <div className="mb-4">
          <h2 id="discover-title" className="text-sm font-semibold text-white">
            Discover communities
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Explore public rooms and find people who follow your games.
          </p>
        </div>
        {discoveryError && (
          <div role="alert" className="mb-3 text-sm text-rose-300">
            {discoveryError}{" "}
            <button type="button" onClick={load} className="ml-2 underline">
              Try again
            </button>
          </div>
        )}
        {loading && discovered.length === 0 && (
          <output className="py-8 text-sm text-zinc-400">
            Finding communities…
          </output>
        )}
        {discover.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {discover.map((community) => (
              <CommunityCard
                key={community.id}
                community={community}
                joined={false}
                joining={joiningSlug === community.slug}
                disabled={joiningSlug !== null}
                onJoin={join}
              />
            ))}
          </div>
        )}
        {!loading && discover.length === 0 && !discoveryError && (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-8 text-center">
            <p className="text-sm text-zinc-400">
              {query
                ? "No communities match your search."
                : "No new public communities to discover yet."}
            </p>
            <button
              type="button"
              onClick={() => (query ? setSearch("") : setShowCreate(true))}
              className="mt-3 text-sm font-semibold text-emerald-400"
            >
              {query ? "Clear search" : "Start a community"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

export const Route = createFileRoute("/communities/")({
  component: CommunitiesPage,
  head: () => ({ meta: [{ title: "Communities | ParlayPal" }, noIndexMeta] }),
});
