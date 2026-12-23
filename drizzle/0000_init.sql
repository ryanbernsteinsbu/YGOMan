CREATE TYPE "public"."condition" AS ENUM('Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged');--> statement-breakpoint
CREATE TYPE "public"."loan_status" AS ENUM('requested', 'approved', 'active', 'returned', 'declined', 'cancelled');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "card" (
	"id" serial PRIMARY KEY NOT NULL,
	"game" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"search_name" text NOT NULL,
	"copy_key" text NOT NULL,
	"attributes" jsonb NOT NULL,
	"image_url" text,
	"thumb_url" text,
	CONSTRAINT "card_game_externalId_unique" UNIQUE("game","external_id")
);
--> statement-breakpoint
CREATE TABLE "copy" (
	"id" serial PRIMARY KEY NOT NULL,
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	"condition" "condition" NOT NULL,
	"owner_id" text NOT NULL,
	"holder_id" text NOT NULL,
	"location_id" integer,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "friendship" (
	"id" serial PRIMARY KEY NOT NULL,
	"requester_id" text NOT NULL,
	"addressee_id" text NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friendship_not_self" CHECK ("friendship"."requester_id" <> "friendship"."addressee_id")
);
--> statement-breakpoint
CREATE TABLE "loan" (
	"id" serial PRIMARY KEY NOT NULL,
	"copy_id" integer NOT NULL,
	"borrower_id" text NOT NULL,
	"status" "loan_status" DEFAULT 'requested' NOT NULL,
	"due_on" date,
	"from_location_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "location" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"parent_id" integer,
	"name" text NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printing" (
	"id" serial PRIMARY KEY NOT NULL,
	"card_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"code" text NOT NULL,
	"set_name" text NOT NULL,
	"variant" text NOT NULL,
	"label" text,
	"url" text NOT NULL,
	"prices" jsonb NOT NULL,
	CONSTRAINT "printing_productId_unique" UNIQUE("product_id")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"friend_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_friendCode_unique" UNIQUE("friend_code")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_printing_id_printing_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_holder_id_user_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendship" ADD CONSTRAINT "friendship_requester_id_user_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendship" ADD CONSTRAINT "friendship_addressee_id_user_id_fk" FOREIGN KEY ("addressee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_copy_id_copy_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."copy"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_borrower_id_user_id_fk" FOREIGN KEY ("borrower_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_from_location_id_location_id_fk" FOREIGN KEY ("from_location_id") REFERENCES "public"."location"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location" ADD CONSTRAINT "location_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location" ADD CONSTRAINT "location_parent_id_location_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing" ADD CONSTRAINT "printing_card_id_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copy_owner_id_index" ON "copy" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "copy_holder_id_index" ON "copy" USING btree ("holder_id");--> statement-breakpoint
CREATE INDEX "copy_printing_id_index" ON "copy" USING btree ("printing_id");--> statement-breakpoint
CREATE INDEX "copy_location_id_index" ON "copy" USING btree ("location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "friendship_pair" ON "friendship" USING btree (least("requester_id", "addressee_id"),greatest("requester_id", "addressee_id"));--> statement-breakpoint
CREATE UNIQUE INDEX "loan_one_per_copy" ON "loan" USING btree ("copy_id") WHERE "loan"."status" in ('approved', 'active');--> statement-breakpoint
CREATE UNIQUE INDEX "loan_one_request" ON "loan" USING btree ("copy_id","borrower_id") WHERE "loan"."status" = 'requested';--> statement-breakpoint
CREATE INDEX "loan_borrower_id_index" ON "loan" USING btree ("borrower_id");--> statement-breakpoint
CREATE INDEX "location_user_id_index" ON "location" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "printing_card_id_index" ON "printing" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "printing_code_index" ON "printing" USING btree ("code" text_pattern_ops);--> statement-breakpoint
CREATE VIEW "public"."location_path" AS (
  with recursive tree as (
    select id, user_id, name as path, hidden, array[id] as ancestors from location where parent_id is null
    union all
    select l.id, l.user_id, tree.path || ' / ' || l.name, tree.hidden or l.hidden, tree.ancestors || l.id
    from location l join tree on l.parent_id = tree.id
  )
  select id, user_id, path, hidden, ancestors from tree);