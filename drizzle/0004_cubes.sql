CREATE TABLE "draft" (
	"token" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"cube_id" integer,
	"game" text NOT NULL,
	"name" text NOT NULL,
	"rules" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"settings" jsonb NOT NULL,
	"cube" jsonb NOT NULL,
	"players" jsonb NOT NULL,
	"invited" text[] DEFAULT '{}' NOT NULL,
	"state" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "kind" text DEFAULT 'deck' NOT NULL;--> statement-breakpoint
ALTER TABLE "shared_deck" ADD COLUMN "kind" text DEFAULT 'deck' NOT NULL;--> statement-breakpoint
ALTER TABLE "draft" ADD CONSTRAINT "draft_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft" ADD CONSTRAINT "draft_cube_id_deck_id_fk" FOREIGN KEY ("cube_id") REFERENCES "public"."deck"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "draft_players_index" ON "draft" USING gin ("players");--> statement-breakpoint
CREATE INDEX "draft_invited_index" ON "draft" USING gin ("invited");