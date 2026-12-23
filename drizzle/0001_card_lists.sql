ALTER TABLE "card" ADD COLUMN "type_line" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "card" ADD COLUMN "list_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "card_list_ids_index" ON "card" USING gin ("list_ids");