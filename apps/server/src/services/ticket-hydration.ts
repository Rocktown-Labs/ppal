/* oxlint-disable no-await-in-loop -- Provider calls share an account-wide QPS budget. */
import type { ExtractionResult } from "@ppal/contracts/uploads";

import { getDb } from "../lib/database";
import {
  ensureSportScheduleHydrated,
  resolveSportSlugFromHint,
} from "./schedules";
import { ensureEventLineupsHydrated, SPORTSAPI_PRO_PROVIDER } from "./sports";
import type { EventRow } from "./sports";
import { eventHintDateRange, scoreEvent } from "./ticket-resolution";

type HydrationEvent = EventRow & {
  away_name: string | null;
  away_short_name: string | null;
  home_name: string | null;
  home_short_name: string | null;
  lineups_synced_at: number | null;
};

/** Fetch only the sport/day and likely matchups needed by this slip. */
export const hydrateCatalogForLegs = async (
  legs: ExtractionResult["legs"],
  workerEnv: Env
): Promise<void> => {
  const schedules = new Set<string>();
  const lineups = new Set<string>();
  for (const leg of legs) {
    const sportSlug = resolveSportSlugFromHint(leg.sport, leg.league);
    if (!sportSlug) {
      continue;
    }
    const dateRange = eventHintDateRange(leg.eventHint);
    const date = new Date(dateRange?.[0] ?? Date.now())
      .toISOString()
      .slice(0, 10);
    const scheduleKey = `${sportSlug}:${date}`;
    if (!schedules.has(scheduleKey)) {
      schedules.add(scheduleKey);
      await ensureSportScheduleHydrated({ date, sportSlug, workerEnv });
    }
    if (leg.subjectType !== "player") {
      continue;
    }
    const start = Date.parse(`${date}T00:00:00Z`);
    const events = await getDb(workerEnv)
      .prepare(
        `SELECT e.*, l.sport_id, l.slug AS league_slug,
        home.name AS home_name, home.short_name AS home_short_name,
        away.name AS away_name, away.short_name AS away_short_name
       FROM sports_events e JOIN leagues l ON l.id = e.league_id
       LEFT JOIN participants home ON home.id = e.home_participant_id
       LEFT JOIN participants away ON away.id = e.away_participant_id
       WHERE l.sport_id = ? AND e.provider = ? AND e.status != 'cancelled'
         AND e.starts_at >= ? AND e.starts_at < ?
         AND (?::text IS NULL OR lower(l.slug) = lower(?) OR lower(l.name) = lower(?))
       ORDER BY e.starts_at LIMIT 100`
      )
      .bind(
        `sport:${sportSlug}`,
        SPORTSAPI_PRO_PROVIDER,
        start,
        start + 86_400_000,
        leg.league,
        leg.league,
        leg.league
      )
      .all<HydrationEvent>();
    const ranked = events.results
      .map((event) => ({ event, score: scoreEvent(event, leg.eventHint) }))
      .filter(({ score }) => score > 0 || events.results.length <= 3)
      .toSorted((a, b) => b.score - a.score)
      .slice(0, 3);
    for (const { event } of ranked) {
      if (lineups.has(event.id) || lineups.size >= 6) {
        continue;
      }
      lineups.add(event.id);
      await ensureEventLineupsHydrated(event, workerEnv);
    }
  }
};
