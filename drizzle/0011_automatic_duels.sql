CREATE TABLE "rule_file" (
	"game" text NOT NULL,
	"name" text NOT NULL,
	"release" integer NOT NULL,
	"body" text NOT NULL,
	CONSTRAINT "rule_file_game_name_release_pk" PRIMARY KEY("game","name","release")
);
--> statement-breakpoint
ALTER TABLE "duel" ADD COLUMN "automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "duel" ADD COLUMN "ruled" jsonb;