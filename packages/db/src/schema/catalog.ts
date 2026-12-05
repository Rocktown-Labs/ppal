import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  doublePrecision,
  index,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { createdAtColumn, updatedAtColumn } from "./columns";

export const sports = pgTable("sports", {
  createdAt: createdAtColumn(),
  icon: text("icon"),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  updatedAt: updatedAtColumn(),
});

export const leagues = pgTable(
  "leagues",
  {
    createdAt: createdAtColumn(),
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    provider: text("provider").notNull(),
    providerKey: text("provider_key"),
    slug: text("slug").notNull().unique(),
    sportId: text("sport_id")
      .notNull()
      .references(() => sports.id, { onDelete: "cascade" }),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("leagues_sport_id_idx").on(table.sportId),
    uniqueIndex("leagues_provider_key_uidx").on(
      table.provider,
      table.providerKey
    ),
  ]
);

export const participants = pgTable(
  "participants",
  {
    createdAt: createdAtColumn(),
    id: text("id").primaryKey(),
    leagueId: text("league_id").references(() => leagues.id, {
      onDelete: "set null",
    }),
    metadata: text("metadata"),
    name: text("name").notNull(),
    provider: text("provider").notNull(),
    providerParticipantId: text("provider_participant_id"),
    shortName: text("short_name"),
    sportId: text("sport_id")
      .notNull()
      .references(() => sports.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check("participants_type_check", sql`${table.type} in ('player', 'team')`),
    index("participants_league_id_idx").on(table.leagueId),
    index("participants_name_idx").on(table.name),
    index("participants_sport_id_idx").on(table.sportId),
    uniqueIndex("participants_provider_id_uidx").on(
      table.provider,
      table.providerParticipantId
    ),
  ]
);

export const markets = pgTable(
  "markets",
  {
    createdAt: createdAtColumn(),
    id: text("id").primaryKey(),
    metadata: text("metadata"),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    sportId: text("sport_id").references(() => sports.id, {
      onDelete: "set null",
    }),
    subjectType: text("subject_type").notNull(),
    updatedAt: updatedAtColumn(),
    valueType: text("value_type").notNull(),
  },
  (table) => [
    check(
      "markets_subject_type_check",
      sql`${table.subjectType} in ('player', 'team', 'game')`
    ),
    check(
      "markets_value_type_check",
      sql`${table.valueType} in ('numeric', 'binary', 'moneyline', 'spread')`
    ),
    index("markets_sport_id_idx").on(table.sportId),
  ]
);

export const sportsEvents = pgTable(
  "sports_events",
  {
    awayParticipantId: text("away_participant_id").references(
      () => participants.id,
      {
        onDelete: "set null",
      }
    ),
    awayScore: doublePrecision("away_score"),
    createdAt: createdAtColumn(),
    homeParticipantId: text("home_participant_id").references(
      () => participants.id,
      {
        onDelete: "set null",
      }
    ),
    homeScore: doublePrecision("home_score"),
    id: text("id").primaryKey(),
    lastSyncedAt: bigint("last_synced_at", { mode: "number" }),
    leagueId: text("league_id")
      .notNull()
      .references(() => leagues.id, { onDelete: "cascade" }),
    lineupsSyncedAt: bigint("lineups_synced_at", { mode: "number" }),
    nextPollAt: bigint("next_poll_at", { mode: "number" }),
    pollLeaseUntil: bigint("poll_lease_until", { mode: "number" }),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    providerPayload: text("provider_payload"),
    startsAt: bigint("starts_at", { mode: "number" }).notNull(),
    status: text("status").notNull().default("scheduled"),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      "sports_events_status_check",
      sql`${table.status} in ('scheduled', 'live', 'final', 'postponed', 'cancelled')`
    ),
    index("sports_events_due_poll_idx").on(
      table.status,
      table.nextPollAt,
      table.pollLeaseUntil
    ),
    index("sports_events_league_starts_at_idx").on(
      table.leagueId,
      table.startsAt
    ),
    uniqueIndex("sports_events_provider_id_uidx").on(
      table.provider,
      table.providerEventId
    ),
  ]
);

export const providerScheduleSyncs = pgTable(
  "provider_schedule_syncs",
  {
    createdAt: createdAtColumn(),
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    scheduleDate: text("schedule_date").notNull(),
    sportSlug: text("sport_slug").notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("provider_schedule_syncs_key_uidx").on(
      table.provider,
      table.sportSlug,
      table.scheduleDate
    ),
  ]
);

/** Provider-confirmed participation, including players who have no stats yet. */
export const sportsEventParticipants = pgTable(
  "sports_event_participants",
  {
    participantId: text("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    sportsEventId: text("sports_event_id")
      .notNull()
      .references(() => sportsEvents.id, { onDelete: "cascade" }),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("sports_event_participants_event_player_uidx").on(
      table.sportsEventId,
      table.participantId
    ),
    index("sports_event_participants_player_idx").on(table.participantId),
  ]
);
