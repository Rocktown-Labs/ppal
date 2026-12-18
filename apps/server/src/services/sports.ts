import { setTimeout as delay } from "node:timers/promises";

import { marketDefinitions } from "@ppal/contracts/markets";
/* oxlint-disable no-await-in-loop -- Leg updates are serialized per event for deterministic settlement. */
import { sportsPollQueueMessageSchema } from "@ppal/contracts/queues";
import type {
  NotificationIntervalMinutes,
  SportsEventStatus,
  TicketLegOperator,
  TicketLegStatus,
  TicketStatus,
} from "@ppal/contracts/tickets";
import { evaluateLeg } from "@ppal/domain/tracking/evaluate-leg";
import { evaluateTicket } from "@ppal/domain/tracking/evaluate-ticket";

import { getDb } from "../lib/database";
import { refreshHistoricalBatch } from "./historical-imports";
import { publishNotification } from "./notifications";
import type { ProductBudgetDecision } from "./sports-budget";
import {
  livePollQuotaReserve,
  parseRateLimitResetMs as parseProviderReset,
} from "./sports-budget";
import {
  buildProgressLine,
  firstPregamePollAt,
  isProgressNotificationDue,
  isSharedEventPayloadFresh,
  pollingDelayMs,
} from "./sports-progress";

export interface EventRow {
  away_participant_id: string | null;
  away_score: number | null;
  home_participant_id: string | null;
  home_score: number | null;
  id: string;
  last_synced_at?: number | null;
  league_id: string;
  league_slug: string;
  provider_event_id: string;
  provider_payload?: string | null;
  starts_at: number;
  status: SportsEventStatus;
  sport_id: string;
}

interface TrackingRow {
  current_value: number | null;
  historical_import_batch_id: string | null;
  ingestion_mode: "historical" | "single";
  leg_id: string;
  leg_status: TicketLegStatus;
  lost_at: number | null;
  market_id: string;
  market_components: string | null;
  market_slug: string;
  notification_interval_minutes: NotificationIntervalMinutes;
  operator: TicketLegOperator;
  participant_id: string | null;
  provider_participant_id: string | null;
  settled_at: number | null;
  target_value: number | null;
  ticket_id: string;
  ticket_status: TicketStatus;
  last_progress_notified_at: number | null;
  user_id: string;
  won_at: number | null;
}

export const SPORTSAPI_PRO_PROVIDER = "sportsapipro";
export const SPORTSAPI_PRO_BASE_URL = "https://api.sportsapipro.com";

export const SPORTSAPI_SPORT_PATHS: Record<string, string> = {
  baseball: "baseball",
  basketball: "basketball",
  football: "american-football",
  golf: "golf",
  hockey: "hockey",
  mma: "mma",
  racing: "motorsport",
  soccer: "football",
  tennis: "tennis",
};

const sportSlugFromId = (sportId: string): string =>
  sportId.replace(/^sport:/u, "").toLowerCase();

export const buildSportsApiMatchPath = (
  sportSlug: string,
  providerEventId: string
): string => {
  const apiSport = SPORTSAPI_SPORT_PATHS[sportSlug.toLowerCase()];
  if (!apiSport) {
    throw new Error(`Unsupported SportsAPI Pro sport: ${sportSlug}`);
  }
  return `/v2/${apiSport}/api/match/${encodeURIComponent(providerEventId)}`;
};

export const buildSportsApiLineupsPath = (
  sportSlug: string,
  providerEventId: string
): string => `${buildSportsApiMatchPath(sportSlug, providerEventId)}/lineups`;

const marketStatKeys = Object.fromEntries(
  Object.entries(marketDefinitions).map(([slug, definition]) => [
    slug,
    [...definition.statKeys],
  ])
) as Record<string, string[]>;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const collectRecords = (
  value: unknown,
  records: Record<string, unknown>[]
): void => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectRecords(item, records);
    }
    return;
  }
  const record = asRecord(value);
  if (!record) {
    return;
  }
  const nestedPlayer = asRecord(record.player);
  if (
    nestedPlayer &&
    (typeof nestedPlayer.id === "number" ||
      typeof nestedPlayer.id === "string") &&
    (nestedPlayer.name || nestedPlayer.full_name)
  ) {
    records.push({
      ...nestedPlayer,
      id: String(nestedPlayer.id),
      statistics: record.statistics ?? {},
    });
    return;
  }
  if (
    (typeof record.id === "number" ||
      typeof record.id === "string" ||
      typeof record.sr_id === "string") &&
    (record.statistics || record.result || typeof record.position === "number")
  ) {
    records.push({
      ...record,
      ...(record.id === undefined ? {} : { id: String(record.id) }),
    });
  }
  for (const child of Object.values(record)) {
    collectRecords(child, records);
  }
};

export const findNumber = (
  value: unknown,
  keys: readonly string[]
): number | null => {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  for (const key of keys) {
    if (typeof record[key] === "number") {
      return record[key];
    }
  }
  for (const child of Object.values(record)) {
    const found = findNumber(child, keys);
    if (found !== null) {
      return found;
    }
  }
  return null;
};

export const normalizeStatus = (
  summary: Record<string, unknown>,
  previous: SportsEventStatus
): SportsEventStatus => {
  const data = asRecord(summary.data) ?? summary;
  const eventObj = asRecord(data.event) ?? data;
  const game = asRecord(data.game);
  const eventStatus = asRecord(data.sport_event_status);
  const statusObj = asRecord(eventObj?.status ?? data.status);
  const raw = String(
    statusObj?.type ??
      game?.status ??
      eventStatus?.status ??
      eventStatus?.match_status ??
      (typeof data.status === "string" ? data.status : "") ??
      ""
  ).toLowerCase();
  if (["inprogress", "live", "started", "pause"].includes(raw)) {
    return "live";
  }
  if (["closed", "complete", "final", "ended", "finished"].includes(raw)) {
    return "final";
  }
  if (raw === "postponed") {
    return "postponed";
  }
  if (raw === "canceled" || raw === "cancelled") {
    return "cancelled";
  }
  return previous;
};

export const summaryScores = (
  summary: Record<string, unknown>,
  event: EventRow
): { away: number | null; home: number | null } => {
  const data = asRecord(summary.data) ?? summary;
  const eventObj = asRecord(data.event) ?? data;
  const game = asRecord(data.game);
  const home = asRecord(
    eventObj?.homeScore ?? summary.homeScore ?? game?.home ?? summary.home
  );
  const away = asRecord(
    eventObj?.awayScore ?? summary.awayScore ?? game?.away ?? summary.away
  );
  const eventStatus = asRecord(data.sport_event_status);
  return {
    away:
      findNumber(away, ["current", "display", "points", "runs", "score"]) ??
      (typeof eventStatus?.away_score === "number"
        ? eventStatus.away_score
        : event.away_score),
    home:
      findNumber(home, ["current", "display", "points", "runs", "score"]) ??
      (typeof eventStatus?.home_score === "number"
        ? eventStatus.home_score
        : event.home_score),
  };
};

const sha256Hex = async (value: string): Promise<string> => {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
};

const participantName = (record: Record<string, unknown>): string => {
  const direct = record.full_name ?? record.name ?? record.display_name;
  if (typeof direct === "string" && direct.trim()) {
    return direct.trim();
  }
  const first = String(record.first_name ?? record.preferred_name ?? "").trim();
  const last = String(record.last_name ?? "").trim();
  return `${first} ${last}`.trim();
};

export const upsertObservedParticipants = async (
  event: EventRow,
  records: Record<string, unknown>[],
  workerEnv: Env
): Promise<void> => {
  const unique = new Map<string, Record<string, unknown>>();
  for (const record of records) {
    const providerId = String(record.id ?? record.sr_id ?? "");
    if (providerId && participantName(record)) {
      unique.set(providerId, record);
    }
  }
  const values = [...unique.entries()];
  for (let start = 0; start < values.length; start += 100) {
    const statements = values
      .slice(start, start + 100)
      .map(([providerId, record]) => {
        const name = participantName(record);
        return getDb(workerEnv)
          .prepare(
            `INSERT INTO participants (id, league_id, name, provider, provider_participant_id, short_name, sport_id, type, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'player', ?)
         ON CONFLICT(provider, provider_participant_id) DO UPDATE SET name = excluded.name,
           short_name = excluded.short_name, league_id = excluded.league_id,
           sport_id = excluded.sport_id, updated_at = excluded.updated_at`
          )
          .bind(
            `participant:${SPORTSAPI_PRO_PROVIDER}:${providerId}`,
            event.league_id,
            name,
            SPORTSAPI_PRO_PROVIDER,
            providerId,
            String(record.abbr_name ?? record.abbreviation ?? name),
            event.sport_id,
            Date.now()
          );
      });
    if (statements.length > 0) {
      await getDb(workerEnv).batch(statements);
      await getDb(workerEnv).batch(
        values.slice(start, start + 100).map(([providerId]) =>
          getDb(workerEnv)
            .prepare(
              `INSERT INTO sports_event_participants (sports_event_id, participant_id, updated_at)
             SELECT ?, id, ? FROM participants WHERE provider = ? AND provider_participant_id = ?
             ON CONFLICT(sports_event_id, participant_id) DO UPDATE SET updated_at = excluded.updated_at`
            )
            .bind(event.id, Date.now(), SPORTSAPI_PRO_PROVIDER, providerId)
        )
      );
    }
  }
};

const positiveNumber = (
  value: string | undefined,
  fallback: number
): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const sportsApiDailyQuota = (workerEnv: Env): number =>
  Math.floor(positiveNumber(workerEnv.SPORTSAPI_PRO_DAILY_QUOTA, 100));

/** Schedule and roster calls leave this many requests for in-game polls. */
export const sportsApiBackgroundReserve = (workerEnv: Env): number =>
  livePollQuotaReserve(sportsApiDailyQuota(workerEnv));

export const acquireSportsApiBudget = async (
  workerEnv: Env,
  options: { reserve?: number; waitForQps?: boolean } | boolean = false
): Promise<ProductBudgetDecision> => {
  const waitForQps =
    typeof options === "boolean" ? options : options.waitForQps === true;
  const reserve = typeof options === "boolean" ? 0 : (options.reserve ?? 0);
  const namespace = workerEnv.SPORTRADAR_PRODUCT_BUDGET;
  const stub = namespace.get(namespace.idFromName("sportsapipro:global"));
  const decision = await stub.acquire({
    qps: positiveNumber(workerEnv.SPORTSAPI_PRO_QPS, 2),
    reserve,
    rollingQuota: sportsApiDailyQuota(workerEnv),
    rollingWindowMs: 24 * 60 * 60 * 1000,
  });
  if (
    waitForQps &&
    !decision.granted &&
    decision.remaining > 0 &&
    decision.retryAfterMs <= 2000
  ) {
    await delay(decision.retryAfterMs + 10);
    return await acquireSportsApiBudget(workerEnv, {
      reserve,
      waitForQps: false,
    });
  }
  return decision;
};

const parseRateLimitResetMs = (rawHeader: string | null): number | null =>
  parseProviderReset(rawHeader, Date.now());

export const syncSportsApiQuotaHeaders = async (
  headers: Headers,
  workerEnv: Env
): Promise<void> => {
  const remainingHeader = headers.get("x-ratelimit-remaining");
  const resetHeader = headers.get("x-ratelimit-reset");
  const remaining =
    remainingHeader !== null &&
    remainingHeader.trim() !== "" &&
    Number.isFinite(Number(remainingHeader))
      ? Number(remainingHeader)
      : null;
  const resetAt = parseRateLimitResetMs(resetHeader);
  if (remaining === null && resetAt === null) {
    return;
  }
  const namespace = workerEnv.SPORTRADAR_PRODUCT_BUDGET;
  const stub = namespace.get(namespace.idFromName("sportsapipro:global"));
  await stub.syncQuota({ remaining, resetAt });
};

const fetchSportsApiJson = async (
  path: string,
  workerEnv: Env
): Promise<{ payload: Record<string, unknown>; text: string }> => {
  const apiKey = workerEnv.SPORTSAPI_PRO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("SPORTSAPI_PRO_API_KEY is not configured");
  }
  const url = new URL(path, SPORTSAPI_PRO_BASE_URL);
  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      "user-agent": "ParlayPal/2.0",
      "x-api-key": apiKey,
    },
  });
  await syncSportsApiQuotaHeaders(response.headers, workerEnv);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`SportsAPI Pro request failed (${response.status})`);
  }
  return {
    payload: JSON.parse(text) as Record<string, unknown>,
    text,
  };
};

const fetchSummary = async (
  event: EventRow,
  needsPlayerBoxscore: boolean,
  workerEnv: Env
): Promise<{ payload: Record<string, unknown>; sequence: string }> => {
  const sportSlug = sportSlugFromId(event.sport_id);
  const matchPath = buildSportsApiMatchPath(sportSlug, event.provider_event_id);
  const match = await fetchSportsApiJson(matchPath, workerEnv);
  let combinedPayload: Record<string, unknown> = match.payload;
  let hashInput = match.text;

  if (needsPlayerBoxscore) {
    const lineupBudget = await acquireSportsApiBudget(workerEnv, true);
    if (lineupBudget.granted) {
      try {
        const lineups = await fetchSportsApiJson(
          buildSportsApiLineupsPath(sportSlug, event.provider_event_id),
          workerEnv
        );
        combinedPayload = {
          ...match.payload,
          lineups: lineups.payload,
        };
        hashInput = `${match.text}:${lineups.text}`;
      } catch (error) {
        // Lineups may not be published before tip-off/kickoff; continue with match scores.
        workerEnv.ANALYTICS.writeDataPoint({
          blobs: [
            "sportsapipro.lineups_unavailable",
            sportSlug,
            error instanceof Error ? error.message.slice(0, 120) : "unknown",
          ],
          doubles: [1],
          indexes: [event.id],
        });
      }
    }
  }

  return {
    payload: combinedPayload,
    sequence: await sha256Hex(hashInput),
  };
};

const releaseEventLease = async (
  eventId: string,
  leaseToken: number,
  workerEnv: Env
): Promise<void> => {
  await getDb(workerEnv)
    .prepare(
      "UPDATE sports_events SET poll_lease_until = NULL WHERE id = ? AND poll_lease_until = ?"
    )
    .bind(eventId, leaseToken)
    .run();
};

interface ProgressLegRow {
  away_name: string | null;
  away_score: number | null;
  current_value: number | null;
  home_name: string | null;
  home_score: number | null;
  id: string;
  last_notified_snapshot: string | null;
  market_slug: string;
  status: TicketLegStatus;
  subject_name: string;
  target_value: number | null;
}

const terminalTicketStatuses = new Set<TicketStatus>([
  "lost",
  "partially_void",
  "push",
  "settled",
  "void",
  "won",
]);

const publishTicketProgress = async ({
  eventId,
  sequence,
  status,
  ticketId,
  ticketState,
  workerEnv,
}: {
  eventId: string;
  sequence: string;
  status: TicketStatus;
  ticketId: string;
  ticketState: {
    lastProgressNotifiedAt: number | null;
    notificationIntervalMinutes: NotificationIntervalMinutes;
    userId: string;
  };
  workerEnv: Env;
}): Promise<void> => {
  const now = Date.now();
  const terminal = terminalTicketStatuses.has(status);
  if (
    !terminal &&
    !isProgressNotificationDue({
      interval: ticketState.notificationIntervalMinutes,
      lastNotifiedAt: ticketState.lastProgressNotifiedAt,
      now,
    })
  ) {
    return;
  }
  const legs = await getDb(workerEnv)
    .prepare(
      `SELECT away.name AS away_name, e.away_score, l.current_value,
      home.name AS home_name, e.home_score, l.id, l.last_notified_snapshot,
      m.slug AS market_slug, l.status, l.subject_name, l.target_value
     FROM ticket_legs l
     JOIN markets m ON m.id = l.market_id
     LEFT JOIN sports_events e ON e.id = l.sports_event_id
     LEFT JOIN participants away ON away.id = e.away_participant_id
     LEFT JOIN participants home ON home.id = e.home_participant_id
     WHERE l.ticket_id = ? ORDER BY l.created_at, l.id`
    )
    .bind(ticketId)
    .all<ProgressLegRow>();
  const lines = legs.results
    .map((leg) =>
      buildProgressLine({
        awayName: leg.away_name,
        awayScore: leg.away_score,
        currentValue: leg.current_value,
        homeName: leg.home_name,
        homeScore: leg.home_score,
        id: leg.id,
        lastNotifiedSnapshot: leg.last_notified_snapshot,
        marketSlug: leg.market_slug,
        status: leg.status,
        subjectName: leg.subject_name,
        targetValue: leg.target_value,
      })
    )
    .filter((line) => line !== null);
  if (lines.length === 0 && !terminal) {
    return;
  }

  const cutoff = now - pollingDelayMs(ticketState.notificationIntervalMinutes);
  const claim = await getDb(workerEnv)
    .prepare(
      terminal
        ? "UPDATE tickets SET last_progress_notified_at = ? WHERE id = ?"
        : `UPDATE tickets SET last_progress_notified_at = ? WHERE id = ?
         AND (last_progress_notified_at IS NULL OR last_progress_notified_at <= ?)`
    )
    .bind(...(terminal ? [now, ticketId] : [now, ticketId, cutoff]))
    .run();
  if (claim.meta.changes === 0) {
    return;
  }

  const visibleLines = lines.slice(0, 4).map(({ text }) => text);
  if (lines.length > visibleLines.length) {
    visibleLines.push(`+${lines.length - visibleLines.length} more changes`);
  }
  if (terminal) {
    visibleLines.push(`Ticket settled ${status}.`);
  }
  await publishNotification({
    body: visibleLines.join(" • "),
    milestoneKey: terminal
      ? `${ticketId}:${status}`
      : `${ticketId}:progress:${eventId}:${sequence}`,
    ticketId,
    title: terminal ? `Ticket ${status}` : "Ticket progress update",
    type: terminal ? `ticket.${status}` : "ticket.progress",
    userId: ticketState.userId,
    workerEnv,
  });
  if (lines.length > 0) {
    await getDb(workerEnv).batch(
      lines.map((line) =>
        getDb(workerEnv)
          .prepare(
            "UPDATE ticket_legs SET last_notified_snapshot = ? WHERE id = ?"
          )
          .bind(line.snapshot, line.legId)
      )
    );
  }
};

const readFreshEventPayload = async (
  event: EventRow,
  now: number
): Promise<{ payload: Record<string, unknown>; sequence: string } | null> => {
  const stored = event.provider_payload;
  if (
    !stored ||
    !isSharedEventPayloadFresh({
      lastSyncedAt: event.last_synced_at ?? null,
      now,
    })
  ) {
    return null;
  }
  try {
    const payload = JSON.parse(stored) as Record<string, unknown>;
    if (typeof payload !== "object") {
      return null;
    }
    return { payload, sequence: await sha256Hex(stored) };
  } catch {
    return null;
  }
};

// The orchestration is intentionally linear: claim, observe, evaluate, settle.
// oxlint-disable-next-line complexity
export const processSportsMessage = async (
  body: unknown,
  workerEnv: Env
): Promise<void> => {
  const message = sportsPollQueueMessageSchema.parse(body);
  const event = await getDb(workerEnv)
    .prepare(
      `SELECT e.away_participant_id, e.away_score, e.home_participant_id,
      e.home_score, e.id, e.last_synced_at, e.league_id, e.provider_event_id,
      e.provider_payload, e.starts_at, e.status,
      l.slug AS league_slug, l.sport_id FROM sports_events e
      JOIN leagues l ON l.id = e.league_id
      WHERE e.id = ? AND e.poll_lease_until = ?`
    )
    .bind(message.eventId, Number(message.leaseToken))
    .first<EventRow>();
  if (!event) {
    return;
  }
  const cadence = await getDb(workerEnv)
    .prepare(
      `SELECT MIN(t.notification_interval_minutes) AS minutes
     FROM tracking_subscriptions s
     JOIN ticket_legs l ON l.id = s.ticket_leg_id
     JOIN tickets t ON t.id = l.ticket_id
     WHERE s.sports_event_id = ? AND s.status = 'active'`
    )
    .bind(event.id)
    .first<{ minutes: NotificationIntervalMinutes | null }>();
  if (cadence?.minutes === null || cadence?.minutes === undefined) {
    await getDb(workerEnv).batch([
      getDb(workerEnv)
        .prepare(
          "UPDATE sports_events SET next_poll_at = NULL, poll_lease_until = NULL, updated_at = ? WHERE id = ? AND poll_lease_until = ?"
        )
        .bind(Date.now(), event.id, Number(message.leaseToken)),
    ]);
    return;
  }
  const now = Date.now();
  const firstPollAt = firstPregamePollAt({
    interval: cadence.minutes,
    now,
    startsAt: event.starts_at,
  });
  if (event.status === "scheduled" && firstPollAt > now) {
    await getDb(workerEnv)
      .prepare(
        `UPDATE sports_events SET next_poll_at = ?, poll_lease_until = NULL,
       updated_at = ? WHERE id = ? AND poll_lease_until = ?`
      )
      .bind(firstPollAt, now, event.id, Number(message.leaseToken))
      .run();
    return;
  }
  const reusedPayload = await readFreshEventPayload(event, now);
  let summary: {
    payload: Record<string, unknown>;
    sequence: string;
  };
  let syncedAt = now;
  if (reusedPayload) {
    summary = reusedPayload;
    syncedAt = event.last_synced_at ?? now;
  } else {
    const budget = await acquireSportsApiBudget(workerEnv);
    if (!budget.granted) {
      const retryAt = Date.now() + budget.retryAfterMs;
      await getDb(workerEnv)
        .prepare(
          `UPDATE sports_events SET next_poll_at = ?, poll_lease_until = NULL,
       updated_at = ? WHERE id = ? AND poll_lease_until = ?`
        )
        .bind(retryAt, Date.now(), event.id, Number(message.leaseToken))
        .run();
      return;
    }
    const playerSubCount = await getDb(workerEnv)
      .prepare(
        `SELECT COUNT(*) AS count FROM tracking_subscriptions s
       JOIN ticket_legs l ON l.id = s.ticket_leg_id
       WHERE s.sports_event_id = ? AND s.status = 'active' AND l.subject_type = 'player'`
      )
      .bind(event.id)
      .first<{ count: number }>();
    const needsPlayerBoxscore = (playerSubCount?.count ?? 0) > 0;
    try {
      summary = await fetchSummary(event, needsPlayerBoxscore, workerEnv);
      syncedAt = Date.now();
    } catch (error) {
      // Provider outages or 429s must not trigger the queue's rapid retries:
      // park the event with backoff and return normally.
      const detail =
        error instanceof Error ? error.message : "Unknown provider error";
      const quotaHit = /(?<quota>429|403|quota|limit)/iu.test(detail);
      const retryAt = Date.now() + (quotaHit ? 15 * 60 * 1000 : 2 * 60 * 1000);
      await getDb(workerEnv)
        .prepare(
          `UPDATE sports_events SET next_poll_at = ?, poll_lease_until = NULL,
       updated_at = ? WHERE id = ?`
        )
        .bind(retryAt, Date.now(), event.id)
        .run();
      workerEnv.ANALYTICS.writeDataPoint({
        blobs: ["sportsapipro.poll_failed", event.league_slug],
        doubles: [quotaHit ? 1 : 0],
        indexes: [event.league_slug],
      });
      return;
    }
  }
  const { payload, sequence } = summary;
  const status = normalizeStatus(payload, event.status);
  const scores = summaryScores(payload, event);
  let nextPollAt: number | null = null;
  if (status === "live") {
    nextPollAt = syncedAt + pollingDelayMs(cadence.minutes);
  } else if (status === "scheduled") {
    nextPollAt = Math.max(
      syncedAt + pollingDelayMs(cadence.minutes),
      event.starts_at
    );
  }
  const leaseToken = Number(message.leaseToken);
  const eventUpdate = await getDb(workerEnv)
    .prepare(
      `UPDATE sports_events SET away_score = ?, home_score = ?, last_synced_at = ?,
      next_poll_at = ?, provider_payload = ?, status = ?, updated_at = ?
     WHERE id = ? AND poll_lease_until = ?`
    )
    .bind(
      scores.away,
      scores.home,
      syncedAt,
      nextPollAt,
      JSON.stringify(payload),
      status,
      Date.now(),
      event.id,
      leaseToken
    )
    .run();
  if (eventUpdate.meta.changes === 0) {
    return;
  }

  try {
    const tracked = await getDb(workerEnv)
      .prepare(
        `SELECT l.current_value, l.id AS leg_id, l.lost_at, l.operator,
      l.market_components, l.participant_id, l.settled_at, l.status AS leg_status, l.target_value,
      l.ticket_id, l.won_at, m.id AS market_id, m.slug AS market_slug,
      p.provider_participant_id, t.historical_import_batch_id, t.ingestion_mode,
      t.last_progress_notified_at, t.notification_interval_minutes,
      t.status AS ticket_status, t.user_id
     FROM tracking_subscriptions s
     JOIN ticket_legs l ON l.id = s.ticket_leg_id
     JOIN tickets t ON t.id = l.ticket_id
     JOIN markets m ON m.id = s.market_id
     LEFT JOIN participants p ON p.id = s.participant_id
     WHERE s.sports_event_id = ? AND s.status = 'active'`
      )
      .bind(event.id)
      .all<TrackingRow>();
    const playerRecords: Record<string, unknown>[] = [];
    collectRecords(payload, playerRecords);
    await upsertObservedParticipants(event, playerRecords, workerEnv);
    const affectedTickets = new Map<
      string,
      {
        historicalImportBatchId: string | null;
        ingestionMode: "historical" | "single";
        lastProgressNotifiedAt: number | null;
        notificationIntervalMinutes: NotificationIntervalMinutes;
        status: TicketStatus;
        userId: string;
      }
    >();
    for (const trackedLeg of tracked.results) {
      if (status === "cancelled") {
        const cancelledAt = Date.now();
        await getDb(workerEnv).batch([
          getDb(workerEnv)
            .prepare(
              `UPDATE ticket_legs SET settled_at = ?, status = 'void', updated_at = ?, version = version + 1
           WHERE id = ? AND status IN ('pending', 'live', 'unresolved')`
            )
            .bind(cancelledAt, cancelledAt, trackedLeg.leg_id),
          getDb(workerEnv)
            .prepare(
              "UPDATE tracking_subscriptions SET status = 'completed', updated_at = ? WHERE ticket_leg_id = ?"
            )
            .bind(cancelledAt, trackedLeg.leg_id),
        ]);
        affectedTickets.set(trackedLeg.ticket_id, {
          historicalImportBatchId: trackedLeg.historical_import_batch_id,
          ingestionMode: trackedLeg.ingestion_mode,
          lastProgressNotifiedAt: trackedLeg.last_progress_notified_at,
          notificationIntervalMinutes: trackedLeg.notification_interval_minutes,
          status: trackedLeg.ticket_status,
          userId: trackedLeg.user_id,
        });
        continue;
      }
      const player = playerRecords.find(
        (record) =>
          record.id === trackedLeg.provider_participant_id ||
          record.sr_id === trackedLeg.provider_participant_id
      );
      const components = trackedLeg.market_components
        ? (JSON.parse(trackedLeg.market_components) as string[])
        : [];
      let value: number | null = null;
      if (components.length > 0) {
        let sum = 0;
        let allFound = true;
        for (const component of components) {
          const componentValue = findNumber(
            player?.statistics ?? player,
            marketStatKeys[component] ?? []
          );
          if (componentValue === null) {
            allFound = false;
            break;
          }
          sum += componentValue;
        }
        value = allFound ? sum : null;
      } else {
        value = findNumber(
          player?.statistics ?? player,
          marketStatKeys[trackedLeg.market_slug] ?? []
        );
      }
      if (
        trackedLeg.market_slug === "team_moneyline" ||
        trackedLeg.market_slug === "team_spread"
      ) {
        value =
          trackedLeg.participant_id === event.home_participant_id
            ? scores.home
            : scores.away;
      } else if (trackedLeg.market_slug === "game_total") {
        value =
          scores.home === null || scores.away === null
            ? null
            : scores.home + scores.away;
      } else if (
        ["finish_position", "leaderboard_position"].includes(
          trackedLeg.market_slug
        )
      ) {
        value = findNumber(player, ["position"]);
      } else if (
        ["race_winner", "tournament_winner"].includes(trackedLeg.market_slug)
      ) {
        const position = findNumber(player, ["position"]);
        value = position === null ? null : Number(position === 1);
      }
      if (value === null) {
        if (status === "final") {
          throw new Error(
            `Final provider payload is missing ${trackedLeg.market_slug} for leg ${trackedLeg.leg_id}`
          );
        }
        continue;
      }
      const observationKey = `${SPORTSAPI_PRO_PROVIDER}:${event.id}:${trackedLeg.participant_id}:${trackedLeg.market_id}:${sequence}`;
      await getDb(workerEnv)
        .prepare(
          `INSERT INTO stat_observations (
        idempotency_key, market_id, observed_at, participant_id, provider,
        provider_sequence, sports_event_id, value
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(idempotency_key) DO NOTHING`
        )
        .bind(
          observationKey,
          trackedLeg.market_id,
          Date.now(),
          trackedLeg.participant_id,
          SPORTSAPI_PRO_PROVIDER,
          sequence,
          event.id,
          value
        )
        .run();
      // Observations are shared and deduplicated, but every subscribed leg must
      // still be evaluated against the resulting value.
      const evaluation = evaluateLeg(
        {
          currentValue: trackedLeg.current_value,
          event: {
            awayParticipantId: event.away_participant_id,
            awayScore: scores.away,
            homeParticipantId: event.home_participant_id,
            homeScore: scores.home,
            status,
          },
          lostAt: trackedLeg.lost_at ? new Date(trackedLeg.lost_at) : null,
          operator: trackedLeg.operator,
          participantId: trackedLeg.participant_id,
          settledAt: trackedLeg.settled_at
            ? new Date(trackedLeg.settled_at)
            : null,
          status: trackedLeg.leg_status,
          targetValue: trackedLeg.target_value,
          wonAt: trackedLeg.won_at ? new Date(trackedLeg.won_at) : null,
        },
        value
      );
      await getDb(workerEnv)
        .prepare(
          `UPDATE ticket_legs SET current_value = ?, lost_at = ?, settled_at = ?,
        status = ?, updated_at = ?, version = version + 1, won_at = ? WHERE id = ?`
        )
        .bind(
          evaluation.currentValue,
          evaluation.lostAt?.getTime() ?? null,
          evaluation.settledAt?.getTime() ?? null,
          evaluation.status,
          Date.now(),
          evaluation.wonAt?.getTime() ?? null,
          trackedLeg.leg_id
        )
        .run();
      affectedTickets.set(trackedLeg.ticket_id, {
        historicalImportBatchId: trackedLeg.historical_import_batch_id,
        ingestionMode: trackedLeg.ingestion_mode,
        lastProgressNotifiedAt: trackedLeg.last_progress_notified_at,
        notificationIntervalMinutes: trackedLeg.notification_interval_minutes,
        status: trackedLeg.ticket_status,
        userId: trackedLeg.user_id,
      });
    }

    for (const [ticketId, ticketState] of affectedTickets) {
      const legRows = await getDb(workerEnv)
        .prepare("SELECT status FROM ticket_legs WHERE ticket_id = ?")
        .bind(ticketId)
        .all<{ status: TicketLegStatus }>();
      const result = evaluateTicket({
        legStatuses: legRows.results.map(({ status: legStatus }) => legStatus),
        settledAt: null,
        status: ticketState.status,
      });
      if (result.changed) {
        const providerVerified =
          ticketState.ingestionMode === "historical" &&
          (result.status === "won" ||
            result.status === "lost" ||
            result.status === "void");
        await getDb(workerEnv)
          .prepare(
            `UPDATE tickets SET result_source = CASE WHEN ? = 1 THEN 'historical_provider' ELSE result_source END,
         settled_at = ?, status = ?, updated_at = ?, verification_status = CASE WHEN ? = 1 THEN 'verified' ELSE verification_status END,
         verified_at = CASE WHEN ? = 1 THEN ? ELSE verified_at END, version = version + 1 WHERE id = ?`
          )
          .bind(
            Number(providerVerified),
            result.settledAt?.getTime() ?? null,
            result.status,
            Date.now(),
            Number(providerVerified),
            Number(providerVerified),
            providerVerified ? Date.now() : null,
            ticketId
          )
          .run();
        if (ticketState.historicalImportBatchId) {
          await refreshHistoricalBatch(
            getDb(workerEnv),
            ticketState.historicalImportBatchId
          );
        }
      }
      await publishTicketProgress({
        eventId: event.id,
        sequence,
        status: result.status,
        ticketId,
        ticketState,
        workerEnv,
      });
    }
  } catch (error) {
    // Final scores can arrive before player box scores. Queue redelivery uses
    // the old lease, so also schedule a fresh lease instead of stranding a leg.
    await getDb(workerEnv)
      .prepare(
        "UPDATE sports_events SET next_poll_at = ?, updated_at = ? WHERE id = ? AND poll_lease_until = ?"
      )
      .bind(Date.now() + 2 * 60 * 1000, Date.now(), event.id, leaseToken)
      .run();
    throw error;
  } finally {
    try {
      await releaseEventLease(event.id, leaseToken, workerEnv);
    } catch {
      // Best-effort lease release; lease expires automatically if DB is unavailable.
    }
  }
};

export const enqueueDueSportsEvents = async (workerEnv: Env): Promise<void> => {
  const now = Date.now();
  const leaseUntil = now + 180_000;
  const due = await getDb(workerEnv)
    .prepare(
      `UPDATE sports_events SET poll_lease_until = ?, updated_at = ?
     WHERE id IN (
       SELECT e.id FROM sports_events e
       WHERE e.status IN ('scheduled', 'live', 'final', 'cancelled') AND e.next_poll_at <= ?
         AND (e.poll_lease_until IS NULL OR e.poll_lease_until < ?)
         AND EXISTS (
           SELECT 1 FROM tracking_subscriptions s
           WHERE s.sports_event_id = e.id AND s.status = 'active'
         )
       ORDER BY e.next_poll_at LIMIT 100
     ) RETURNING id`
    )
    .bind(leaseUntil, now, now, now)
    .all<{ id: string }>();
  if (due.results.length === 0) {
    return;
  }
  await workerEnv.SPORTS_QUEUE.sendBatch(
    due.results.map(({ id }) => ({
      body: { eventId: id, leaseToken: String(leaseUntil) },
      contentType: "json" as const,
    }))
  );
};

const LINEUPS_CACHE_TTL_MS = 5 * 60 * 1000;

/** Hydrate pregame rosters before resolving a slip; never infer a player's team. */
export const ensureEventLineupsHydrated = async (
  event: EventRow & { lineups_synced_at: number | null },
  workerEnv: Env
): Promise<void> => {
  const now = Date.now();
  if (
    !workerEnv.SPORTSAPI_PRO_API_KEY?.trim() ||
    (event.lineups_synced_at !== null &&
      now - event.lineups_synced_at < LINEUPS_CACHE_TTL_MS)
  ) {
    return;
  }
  const budget = await acquireSportsApiBudget(workerEnv, {
    reserve: sportsApiBackgroundReserve(workerEnv),
    waitForQps: true,
  });
  if (!budget.granted) {
    return;
  }
  let syncedAt = now;
  try {
    const { payload } = await fetchSportsApiJson(
      buildSportsApiLineupsPath(
        sportSlugFromId(event.sport_id),
        event.provider_event_id
      ),
      workerEnv
    );
    const records: Record<string, unknown>[] = [];
    collectRecords(payload, records);
    await upsertObservedParticipants(event, records, workerEnv);
    if (records.length === 0) {
      syncedAt = now - LINEUPS_CACHE_TTL_MS + 30_000;
    }
  } catch {
    // Pregame lineups may be unpublished; allow an explicit retry after 30 seconds.
    syncedAt = now - LINEUPS_CACHE_TTL_MS + 30_000;
  }
  await getDb(workerEnv)
    .prepare("UPDATE sports_events SET lineups_synced_at = ? WHERE id = ?")
    .bind(syncedAt, event.id)
    .run();
};
