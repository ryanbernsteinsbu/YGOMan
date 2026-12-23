ALTER TABLE "duel" ADD COLUMN "watch" text DEFAULT gen_random_uuid()::text NOT NULL;--> statement-breakpoint
ALTER TABLE "duel" ADD COLUMN "open" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "duel" ADD CONSTRAINT "duel_watch_unique" UNIQUE("watch");