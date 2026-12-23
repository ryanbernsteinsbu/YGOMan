ALTER TABLE "draft" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "draft" ADD COLUMN "due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "draft" ADD COLUMN "seen" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Drafts already running get their next pick deadline when someone next opens them.
UPDATE "draft" SET "due" = now() WHERE "status" = 'drafting';
