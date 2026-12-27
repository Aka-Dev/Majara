CREATE TABLE IF NOT EXISTS "avatars" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"role_and_background" text DEFAULT '' NOT NULL,
	"current_focus" text DEFAULT '' NOT NULL,
	"green_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"red_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"career_profile" jsonb,
	"voice_mode" text DEFAULT 'scout' NOT NULL,
	"localization_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"learned_preferences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "majara_streams" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"avatar_id" text DEFAULT 'default-avatar' NOT NULL,
	"name" text NOT NULL,
	"stream_type" text DEFAULT 'knowledge' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"sources_meta" jsonb NOT NULL,
	"rubric" jsonb NOT NULL,
	"channels" jsonb NOT NULL,
	"schedule" jsonb NOT NULL,
	"email_design" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "archive_entries" ADD COLUMN IF NOT EXISTS "stream_id" text DEFAULT 'default-stream' NOT NULL;--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD COLUMN IF NOT EXISTS "stream_id" text DEFAULT 'default-stream' NOT NULL;--> statement-breakpoint
ALTER TABLE "rss_feeds" ADD COLUMN IF NOT EXISTS "stream_id" text DEFAULT 'default-stream' NOT NULL;--> statement-breakpoint
ALTER TABLE "rss_feeds" DROP CONSTRAINT IF EXISTS "rss_feeds_url_unique";--> statement-breakpoint
ALTER TABLE "archive_entries" DROP CONSTRAINT IF EXISTS "archive_entries_pkey";--> statement-breakpoint
ALTER TABLE "archive_entries" ADD CONSTRAINT "archive_entries_stream_id_normalized_url_pk" PRIMARY KEY("stream_id","normalized_url");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pipeline_runs_stream_started_idx" ON "pipeline_runs" USING btree ("stream_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rss_feeds_stream_url_unique" ON "rss_feeds" USING btree ("stream_id","url");
