<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Stack and documentation

- [Next.js App Router](https://nextjs.org/docs/app) and [React](https://react.dev/)
- [Tailwind CSS](https://tailwindcss.com/docs) and [shadcn/ui](https://ui.shadcn.com/docs)
- [tRPC](https://trpc.io/docs) and [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview)
- [Supabase Auth](https://supabase.com/docs/guides/auth/server-side/nextjs), [Postgres](https://supabase.com/docs/guides/database), and [Realtime](https://supabase.com/docs/guides/realtime)
- [Drizzle ORM](https://orm.drizzle.team/docs/overview) and [Zod](https://zod.dev/)
- TypeScript and pnpm; use the existing App Router structure and path aliases.

## Engineering practices

- Organize feature code around clear responsibilities. Keep server-only code and credentials out of client bundles. Validate external inputs and enforce authorization at the server boundary.
- Always use components from Shadcn, or build components using Shadcn components, unless not possible. This helps maintain a consistent design scheme.
- Verify Supabase identities rather than trusting session data supplied by a client. Drizzle's direct database connection does not automatically apply an end user's RLS context; authorize every query and use appropriately scoped database roles.
- Use Supabase Realtime for live communication and clean up subscriptions. Use tRPC for typed HTTP queries and mutations.
- Favor legible code: use descriptive names, small focused functions, explicit data flow, and consistent formatting. Avoid unnecessary abstraction.
- Write comments for the human maintaining the code: explain why a decision or constraint exists, not how the code works. Do not address the chatbot or describe the act of generating code.
- Keep migrations and environment examples current. Never commit credentials. Run relevant checks and tests for changes; document checks that need external services.
