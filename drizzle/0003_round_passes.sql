CREATE TABLE "round_passes" (
	"round_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	CONSTRAINT "round_passes_round_id_player_id_pk" PRIMARY KEY("round_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "round_passes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "round_passes" ADD CONSTRAINT "round_passes_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_passes" ADD CONSTRAINT "round_passes_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "round_passes_player_idx" ON "round_passes" USING btree ("player_id");--> statement-breakpoint
REVOKE ALL ON public.round_passes FROM PUBLIC, anon, authenticated;--> statement-breakpoint
GRANT SELECT, INSERT ON public.round_passes TO blackjack_app;--> statement-breakpoint
CREATE POLICY blackjack_app_access ON public.round_passes TO blackjack_app USING (true) WITH CHECK (true);
