import { Link } from "@tanstack/react-router";
import { Hash, Plus } from "lucide-react";

import { useCommunityDirectory } from "./community-directory";

export const CommunityNavigation = ({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate?: () => void;
}) => {
  const { communities, error, loading, refresh } = useCommunityDirectory();
  return (
    <nav
      aria-label="Your communities"
      className="my-5 border-t border-zinc-800/80 pt-4"
    >
      <div className="mb-2 flex items-center justify-between px-3">
        <h2 className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
          Your communities
        </h2>
        <Link
          to="/communities"
          onClick={onNavigate}
          aria-label="Discover communities"
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-emerald-400"
        >
          <Plus className="size-3.5" />
        </Link>
      </div>
      {loading && communities.length === 0 && (
        <output className="px-3 py-2 text-xs text-zinc-500">
          Loading communities…
        </output>
      )}
      {error && (
        <div className="px-3 py-2 text-xs text-zinc-400">
          <p role="alert">Couldn’t load your communities.</p>
          <button
            type="button"
            className="mt-1 text-emerald-400"
            onClick={refresh}
          >
            Try again
          </button>
        </div>
      )}
      {!loading && !error && communities.length === 0 && (
        <Link
          to="/communities"
          onClick={onNavigate}
          className="block px-3 py-2 text-xs leading-relaxed text-zinc-500 hover:text-emerald-400"
        >
          Find a community to join →
        </Link>
      )}
      <div className="max-h-60 space-y-1 overflow-y-auto">
        {communities.map((community) => {
          const active = currentPath === `/communities/${community.slug}`;
          return (
            <Link
              key={community.id}
              to="/communities/$slug"
              params={{ slug: community.slug }}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${active ? "bg-emerald-500/10 text-emerald-400" : "text-zinc-400 hover:bg-zinc-800/50 hover:text-white"}`}
            >
              <Hash className="size-3.5 shrink-0" />
              <span className="truncate">{community.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
