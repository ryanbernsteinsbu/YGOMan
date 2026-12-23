CREATE TABLE "played_with" (
	"game" text NOT NULL,
	"family" text NOT NULL,
	"decks" integer NOT NULL,
	"partners" jsonb NOT NULL,
	CONSTRAINT "played_with_game_family_pk" PRIMARY KEY("game","family")
);
--> statement-breakpoint
ALTER TABLE "duel" ADD COLUMN "format" text;--> statement-breakpoint
ALTER TABLE "replay" ADD COLUMN "cards" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "replay_cards_index" ON "replay" USING gin ("cards");--> statement-breakpoint
-- Games that ended before this column existed.
UPDATE "replay" SET "cards" = array(select distinct id::int from (
  select r."first" as part from "replay" r where r."token" = "replay"."token" union all select s."step" from "replay_step" s where s."replay" = "replay"."token"
) parts, lateral (select jsonb_path_query(part, '$.zones.*.cards[*].id') union all select jsonb_path_query(part, '$.log[*].ids[*]')) ids(id) where jsonb_typeof(id) = 'number') WHERE "ended_at" IS NOT NULL;
