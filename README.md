# Blackjack with Friends

A Next.js application using tRPC, Supabase, Drizzle, Tailwind CSS, and shadcn/ui.

## Getting started

1. Install dependencies with `corepack pnpm install`.
2. Copy `.env.example` to `.env.local` and fill in the Supabase project URL, publishable key, and database connection strings from the Supabase dashboard.
3. Start the app with `corepack pnpm dev`.

The application and Drizzle Kit use `DATABASE_URL` for database connections. Set it to the Supabase session pooler connection string, available on the free plan under **Connect** in the Supabase dashboard. Keep the connection string private. For local development, use connection settings appropriate to your database, including TLS where required.

## Database

Define tables in `server/db/schema.ts`, then run `corepack pnpm db:generate` and `corepack pnpm db:migrate`. Commit generated migrations. `corepack pnpm db:studio` opens Drizzle Studio. Direct Drizzle connections do not automatically inherit a user's Supabase session or apply the user's RLS policies: authorize every operation on the server and use a suitably scoped database role.

The `profiles` table is linked to Supabase Auth by user ID. The migration backfills existing users and synchronizes username and email from Auth on signup and subsequent changes. Those fields may be null for accounts that do not have them; usernames are not unique. Authenticated users can read only their own profile through the Data API. Profile changes must go through Supabase Auth; usernames in user metadata are user-editable and must not be used for authorization. The migration must be run by a role allowed to create triggers on `auth.users`.

## API and realtime

Add feature routers under `server/api` and combine them in the root router. Use `protectedProcedure` for authenticated operations and validate input with Zod. Supabase SSR keeps the session in cookies; proxy refreshes it, and protected API procedures verify claims independently.

Supabase Realtime provides the managed WebSocket connection. Use `subscribeToChannel` from `lib/supabase/realtime` in a client effect and return its cleanup function. Configure the relevant Realtime feature, publication, and authorization policies in Supabase before subscribing. Supabase Realtime and tRPC HTTP requests are separate transports.

## Deployment and checks

Set the same environment variables in Vercel for each environment; only the Supabase URL and publishable key belong in public variables. Apply migrations as a separate deployment step with the migration connection. Run `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm build` before deployment. Authentication, database, and Realtime integration checks require a configured Supabase project.

## Authentication

Enable email/password authentication in Supabase. Add each app origin's `/auth/callback` URL (for example, `http://localhost:3000/auth/callback`) to the Supabase Auth redirect allow list, and set the Site URL for your deployment. When email confirmation is enabled, users must open the confirmation link in the same browser used to sign up so the PKCE session can be completed. Authentication checks require a configured Supabase project and email delivery.
