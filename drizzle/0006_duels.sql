CREATE TABLE "duel" (
	"token" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"game" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"players" jsonb NOT NULL,
	"invited" text[] DEFAULT '{}' NOT NULL,
	"state" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"seen" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "duel" ADD CONSTRAINT "duel_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "duel_players_index" ON "duel" USING gin ("players");--> statement-breakpoint
CREATE INDEX "duel_invited_index" ON "duel" USING gin ("invited");