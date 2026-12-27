CREATE TABLE "invited_users" (
	"email" text PRIMARY KEY NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"invited_by" text NOT NULL,
	"max_streams" integer DEFAULT 3 NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pick_feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"stream_id" text NOT NULL,
	"avatar_id" text NOT NULL,
	"run_id" text NOT NULL,
	"resource_url" text NOT NULL,
	"resource_title" text NOT NULL,
	"vote" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_link_tokens" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"stream_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "majara_streams" ADD COLUMN "job_sources" jsonb;--> statement-breakpoint
ALTER TABLE "majara_streams" ADD COLUMN "slack_webhook_url" text;--> statement-breakpoint
CREATE INDEX "pick_feedback_user_created_idx" ON "pick_feedback" USING btree ("user_id","created_at");