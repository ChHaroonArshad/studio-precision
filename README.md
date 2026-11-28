# Studio Precision Gym Management SaaS

Studio Precision is a multi-tenant Gym Management SaaS. The Gym Admin dashboard uses preview data. Sign-in and password recovery use Supabase Auth, and signup remains a private access-request preview. The protected portals require the tenant tables and application read grants.

## Requirements

- Node.js 22 or newer, as required by the Supabase JavaScript SDK
- npm

## Local development

Install dependencies after cloning the project:

```bash
npm ci
```

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in Chrome. Next.js automatically refreshes the page when source files change.

## Hosted Supabase development

The intended Cloud development target is **Gym-Management** (`doudsjfajxbpdpnxawkb`). The Next.js application runs locally, and Supabase services run in that hosted project.

1. Open **Gym-Management** in the Supabase Dashboard and verify the project ref. Copy the project URL and its **publishable** API key into a locally created `.env.local`, using [`.env.example`](.env.example) as the template.
2. Keep real values in `.env.local`. Both `NEXT_PUBLIC_` variables are browser-visible by design. Use the project's `sb_publishable_` key and keep secret keys, service-role keys, and database credentials out of these variables and Git.
3. Verify the project-pinned CLI with `npx supabase --version` after installing dependencies. [`supabase/config.jsonc`](supabase/config.jsonc) is repository-local configuration. Its `project_id` is the local identifier, `studio-precision-dev`.
4. Use the [database activation checklist](docs/phase-3c-database-activation.md) for the ordered migrations, executor checks, and approved test-user provisioning.

The request-scoped Supabase client uses the publishable key and normal Auth sessions. Next.js refreshes the session through its Proxy. The account and portal pages verify the user server-side before checking workspace membership.

## Verification

```bash
npm run lint
npm run typecheck
npm run build
```

## Frontend structure

```text
src/
  app/                 App Router layouts, pages, and route states
  components/
    brand/             Studio Precision identity
    dashboard/         Gym Admin dashboard features
    layout/            Sidebar, top bar, and application shell
    ui/                Reusable shadcn-compatible primitives
  config/              Role-aware navigation configuration
  lib/                 Utilities and temporary preview data
```

The `(gym)` route group keeps Gym Admin presentation separate without changing the public URL. Future Super Admin, Trainer, and Member portals can be introduced in their own route groups and layouts.

## Current boundaries

- All dashboard values are mock data from `src/lib/mock-data.ts`.
- Buttons and future navigation items are visual interaction states only.
- Payment processing and the full business modules are future phases.
