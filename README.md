# Blackjack with Friends

A Next.js application using tRPC, Supabase, Drizzle, Tailwind CSS, and shadcn/ui.

## Getting started

1. Install dependencies with `corepack pnpm install`.
2. Copy `.env.example` to `.env.local` and fill in the Supabase project URL, publishable key, and database connection strings from the Supabase dashboard.
3. Start the app with `corepack pnpm dev`.

The application uses `DATABASE_URL` for server-side queries. Use the Supabase transaction pooler for serverless deployments; prepared statements are disabled for compatibility. Use a direct connection or session pooler for `DIRECT_DATABASE_URL`, which Drizzle Kit uses for migrations. Keep both connection strings private. For local development, use connection settings appropriate to your database, including TLS where required.

## Database

Define tables in `server/db/schema.ts`, then run `corepack pnpm db:generate` and `corepack pnpm db:migrate`. Commit generated migrations. `corepack pnpm db:studio` opens Drizzle Studio. Direct Drizzle connections do not automatically inherit a user's Supabase session or apply the user's RLS policies: authorize every operation on the server and use a suitably scoped database role.

## API and realtime

Add feature routers under `server/api` and combine them in the root router. Use `protectedProcedure` for authenticated operations and validate input with Zod. Supabase SSR keeps the session in cookies; proxy refreshes it, and protected API procedures verify claims independently.

Supabase Realtime provides the managed WebSocket connection. Use `subscribeToChannel` from `lib/supabase/realtime` in a client effect and return its cleanup function. Configure the relevant Realtime feature, publication, and authorization policies in Supabase before subscribing. Supabase Realtime and tRPC HTTP requests are separate transports.

## Deployment and checks

Set the same environment variables in Vercel for each environment; only the Supabase URL and publishable key belong in public variables. Apply migrations as a separate deployment step with the migration connection. Run `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm build` before deployment. Authentication, database, and Realtime integration checks require a configured Supabase project.
