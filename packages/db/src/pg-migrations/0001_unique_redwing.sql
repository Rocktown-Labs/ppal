CREATE TABLE "sports_event_participants" (
	"sports_event_id" text NOT NULL,
	"participant_id" text NOT NULL,
	"updated_at" bigint DEFAULT (extract(epoch from now()) * 1000)::bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sports_events" ADD COLUMN "lineups_synced_at" bigint;--> statement-breakpoint
ALTER TABLE "sports_event_participants" ADD CONSTRAINT "sports_event_participants_sports_event_id_sports_events_id_fk" FOREIGN KEY ("sports_event_id") REFERENCES "public"."sports_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sports_event_participants" ADD CONSTRAINT "sports_event_participants_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sports_event_participants_event_player_uidx" ON "sports_event_participants" USING btree ("sports_event_id","participant_id");--> statement-breakpoint
CREATE INDEX "sports_event_participants_player_idx" ON "sports_event_participants" USING btree ("participant_id");