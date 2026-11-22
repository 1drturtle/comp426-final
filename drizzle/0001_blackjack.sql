CREATE TYPE "public"."blackjack_hand_outcome" AS ENUM('win', 'loss', 'push');--> statement-breakpoint
CREATE TYPE "public"."blackjack_hand_status" AS ENUM('waiting', 'playing', 'stood', 'bust', 'blackjack');--> statement-breakpoint
CREATE TYPE "public"."blackjack_round_phase" AS ENUM('betting', 'playing', 'settled', 'canceled');--> statement-breakpoint
CREATE TABLE "blackjack_tables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "blackjack_tables_name_length" CHECK (char_length("blackjack_tables"."name") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "blackjack_tables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid NOT NULL,
	"sender_id" uuid,
	"message" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_messages_length" CHECK (char_length("chat_messages"."message") between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "round_hands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"player_id" uuid,
	"seat_number" integer NOT NULL,
	"cards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"wager" integer NOT NULL,
	"status" "blackjack_hand_status" DEFAULT 'waiting' NOT NULL,
	"outcome" "blackjack_hand_outcome",
	"chips_returned" integer,
	CONSTRAINT "round_hands_round_player_unique" UNIQUE("round_id","player_id"),
	CONSTRAINT "round_hands_round_seat_unique" UNIQUE("round_id","seat_number"),
	CONSTRAINT "round_hands_even_wager" CHECK ("round_hands"."wager" > 0 and "round_hands"."wager" % 2 = 0),
	CONSTRAINT "round_hands_settlement" CHECK (
    ("round_hands"."outcome" is null and "round_hands"."chips_returned" is null)
    or ("round_hands"."outcome" is not null and "round_hands"."chips_returned" is not null and "round_hands"."chips_returned" >= 0)
  )
);
--> statement-breakpoint
ALTER TABLE "round_hands" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid NOT NULL,
	"phase" "blackjack_round_phase" DEFAULT 'betting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"current_seat" integer,
	"revision" integer DEFAULT 0 NOT NULL,
	"deck" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dealer_cards" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rounds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "table_seats" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"table_id" uuid NOT NULL,
	"seat_number" integer NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_seats_table_seat_unique" UNIQUE("table_id","seat_number"),
	CONSTRAINT "table_seats_number_range" CHECK ("table_seats"."seat_number" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "table_seats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "chip_balance" bigint DEFAULT 1000 NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "avatar_path" text;--> statement-breakpoint
ALTER TABLE "blackjack_tables" ADD CONSTRAINT "blackjack_tables_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_table_id_blackjack_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."blackjack_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_profiles_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_hands" ADD CONSTRAINT "round_hands_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_hands" ADD CONSTRAINT "round_hands_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_table_id_blackjack_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."blackjack_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_seats" ADD CONSTRAINT "table_seats_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_seats" ADD CONSTRAINT "table_seats_table_id_blackjack_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."blackjack_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blackjack_tables_owner_idx" ON "blackjack_tables" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "blackjack_tables_lobby_idx" ON "blackjack_tables" USING btree ("created_at","id") WHERE "blackjack_tables"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "chat_messages_table_history_idx" ON "chat_messages" USING btree ("table_id","sent_at","id");--> statement-breakpoint
CREATE INDEX "chat_messages_sender_idx" ON "chat_messages" USING btree ("sender_id");--> statement-breakpoint
CREATE INDEX "round_hands_player_idx" ON "round_hands" USING btree ("player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rounds_one_active_per_table" ON "rounds" USING btree ("table_id") WHERE "rounds"."phase" in ('betting', 'playing');--> statement-breakpoint
CREATE INDEX "rounds_table_history_idx" ON "rounds" USING btree ("table_id","created_at","id");--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_nonnegative_balance" CHECK ("profiles"."chip_balance" >= 0);
--> statement-breakpoint
REVOKE ALL ON TABLE public.blackjack_tables, public.table_seats, public.rounds, public.round_hands, public.chat_messages
  FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'blackjack_app') THEN
    CREATE ROLE blackjack_app NOLOGIN;
  END IF;
END;
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public, private TO blackjack_app;
--> statement-breakpoint
GRANT SELECT (id, username, chip_balance, avatar_path), UPDATE (chip_balance, avatar_path)
  ON public.profiles TO blackjack_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.blackjack_tables, public.rounds, public.round_hands TO blackjack_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.table_seats TO blackjack_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.chat_messages TO blackjack_app;
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.profiles TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.blackjack_tables TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.table_seats TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.rounds TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.round_hands TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.chat_messages TO blackjack_app USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE FUNCTION private.is_blackjack_table_member(topic text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.table_seats AS seat
    WHERE seat.player_id = (SELECT auth.uid())
      AND topic = 'blackjack:' || seat.table_id::text
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.is_blackjack_table_member(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.is_blackjack_table_member(text) TO authenticated;
--> statement-breakpoint
CREATE POLICY blackjack_table_member_broadcast ON realtime.messages AS PERMISSIVE FOR SELECT TO authenticated
  USING (extension = 'broadcast' AND (SELECT private.is_blackjack_table_member(realtime.topic())));
--> statement-breakpoint
CREATE FUNCTION private.notify_blackjack_table(table_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT realtime.send('{}'::jsonb, 'table_changed', 'blackjack:' || table_id::text, true);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.notify_blackjack_table(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.notify_blackjack_table(uuid) TO blackjack_app;
--> statement-breakpoint
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
CREATE POLICY own_blackjack_avatar_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND name = (SELECT auth.uid())::text || '/avatar');
--> statement-breakpoint
CREATE POLICY own_blackjack_avatar_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND name = (SELECT auth.uid())::text || '/avatar');
--> statement-breakpoint
CREATE POLICY own_blackjack_avatar_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND name = (SELECT auth.uid())::text || '/avatar')
  WITH CHECK (bucket_id = 'avatars' AND name = (SELECT auth.uid())::text || '/avatar');
