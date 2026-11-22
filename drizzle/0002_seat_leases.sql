ALTER TABLE "table_seats" ADD COLUMN "lease_expires_at" timestamp with time zone DEFAULT now() + interval '45000 milliseconds' NOT NULL;--> statement-breakpoint
CREATE INDEX "table_seats_lease_idx" ON "table_seats" USING btree ("lease_expires_at");--> statement-breakpoint
GRANT UPDATE (lease_expires_at) ON public.table_seats TO blackjack_app;
