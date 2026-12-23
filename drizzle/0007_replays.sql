CREATE TABLE "replay" (
	"token" text PRIMARY KEY NOT NULL,
	"game" text NOT NULL,
	"formats" text[] NOT NULL,
	"players" jsonb NOT NULL,
	"first" jsonb NOT NULL,
	"winner" integer,
	"turns" integer DEFAULT 0 NOT NULL,
	"saved_by" text[] DEFAULT '{}' NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "replay_step" (
	"id" serial PRIMARY KEY NOT NULL,
	"replay" text NOT NULL,
	"step" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "duel" ADD COLUMN "replay" text;--> statement-breakpoint
ALTER TABLE "replay_step" ADD CONSTRAINT "replay_step_replay_replay_token_fk" FOREIGN KEY ("replay") REFERENCES "public"."replay"("token") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "replay_players_index" ON "replay" USING gin ("players");--> statement-breakpoint
CREATE INDEX "replay_step_replay_id_index" ON "replay_step" USING btree ("replay","id");