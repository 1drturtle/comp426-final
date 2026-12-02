# Blackjack with Friends

A Next.js application using tRPC, Supabase, Drizzle, Tailwind CSS, and shadcn/ui.

## Getting started

1. Install dependencies with `corepack pnpm install`.
2. Copy `.env.example` to `.env.local` and fill in the Supabase project URL, publishable key, and database connection strings from the Supabase dashboard.
3. Start the app with `corepack pnpm dev`.

Use the Supabase session pooler connection strings from **Connect** in the Supabase dashboard. Set `DATABASE_MIGRATION_URL` to the migration connection with permission to manage roles and the project’s `auth`, `realtime`, and `storage` schemas. After migrating, provision a separate login role and grant it `blackjack_app`. Set `DATABASE_URL` to that login’s connection string. Keep both private and configure TLS where required. Drizzle Kit falls back to `DATABASE_URL` when `DATABASE_MIGRATION_URL` is unset.

## Database

Define tables in `server/db/schema.ts`, then run `corepack pnpm db:generate` and `corepack pnpm db:migrate`. Commit generated migrations. `corepack pnpm db:studio` opens Drizzle Studio. Direct Drizzle connections do not automatically inherit a user's Supabase session or apply the user's RLS policies: authorize every operation on the server and use a suitably scoped database role.

The `profiles` table is linked to Supabase Auth by user ID. The migration backfills existing users and synchronizes username and email from Auth on signup and subsequent changes. Those fields may be null for accounts that do not have them; usernames are not unique. Authenticated users can read only their own profile through the Data API. Profile changes must go through Supabase Auth; usernames in user metadata are user-editable and must not be used for authorization. The migration must be run by a role allowed to create triggers on `auth.users`.

`profiles` initializes accounts with 1,000 virtual chips. The game stores tables, seats, rounds, hands, and chat as separate records. Profile statistics count settled hands. The `avatars` bucket is private and accepts PNG, JPEG, and WebP files up to 2 MiB. Upload with upsert to `<user-id>/avatar`, then call `blackjack.saveAvatar` to store the path.

## API and realtime

Add feature routers under `server/api` and combine them in the root router. Use `protectedProcedure` for authenticated operations and validate input with Zod. Supabase SSR keeps the session in cookies; proxy refreshes it, and protected API procedures verify claims independently.

The `blackjack` router provides lobby, seating, table state, wagering, turn, profile, and chat procedures. Table details and chat require a seat. Use `useLiveTable(tableId)` while seated. It subscribes to private table broadcasts, refreshes data through tRPC, and renews the seat every 10 seconds. After 45 seconds without a heartbeat or gameplay action, the server auto-stands the player when their turn comes up. An expired seat is released once any active wager has settled. Reconnecting before release renews the seat.

Any seated player can open betting. Players choose a fixed chip amount in the table UI or pass for the round. The server deals when all active seats have responded or the betting deadline arrives. With no wagers, it cancels the round.

After settlement, clients follow a shared dealer reveal schedule. Opening a new round or closing the table must wait until the reveal and a short result display finish. A settled round's `deadline_at` stores the start of the reveal; older rounds with no deadline remain immediately available.

The card placement sound, `card-place-2.ogg`, is from [Casino Audio by Kenney](https://kenney.nl/assets/casino-audio) and is licensed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The win and loss sounds are from [Oldschool win and die jump and run sounds by sauer2](https://opengameart.org/content/oldschool-win-and-die-jump-and-run-sounds), also licensed under CC0.

Disable public access in the project's Realtime settings to enforce private channels. The migration authorizes seated users to receive table invalidations. Verify in a development Supabase project that a second seated client sees updates, an unseated client cannot subscribe or read chat, and each of two accounts can upload only its own avatar.

## Round maintenance

Configure a scheduler so rounds settle even when every player disconnects. Set `BLACKJACK_CRON_SECRET` in the app environment to a randomly generated secret. Enable Supabase Cron and `pg_net`, then use Supabase Vault to store the deployed HTTPS origin as `blackjack_app_origin` (without a trailing slash) and the same secret as `blackjack_cron_secret`. Run this SQL in the project for that deployment.

```sql
select cron.schedule(
  'blackjack-round-maintenance',
  '10 seconds',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'blackjack_app_origin')
      || '/api/internal/blackjack/tick',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name = 'blackjack_cron_secret')
    ),
    timeout_milliseconds := 8000
  );
  $$
);
```

On a development deployment, place a solo wager, close the table tab, and wait for the seat lease and the next maintenance tick. The round should settle normally and the seat should become available. The endpoint returns HTTP 200 on a successful tick.

## Deployment and checks

Set the runtime variables in Vercel for each environment. Apply migrations as a separate deployment step with the migration connection. Run `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm build` before deployment. Authentication, database, and Realtime integration checks require a configured Supabase project.

## Authentication

Enable email/password authentication in Supabase. Add each app origin's `/auth/callback` URL (for example, `http://localhost:3000/auth/callback`) to the Supabase Auth redirect allow list, and set the Site URL for your deployment. When email confirmation is enabled, users must open the confirmation link in the same browser used to sign up so the PKCE session can be completed. Authentication checks require a configured Supabase project and email delivery.
