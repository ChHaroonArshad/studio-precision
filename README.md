# Studio Precision Gym Management SaaS

Phase 1A establishes the frontend foundation for a multi-tenant Gym Management SaaS. The current screen is a responsive Gym Admin dashboard populated with clearly labeled preview data. Authentication, Supabase, and production APIs are intentionally not part of this phase.

## Requirements

- Node.js 20.9 or newer
- npm

## Local development

Install dependencies after cloning the project:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in Chrome. Next.js automatically refreshes the page when source files change.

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
- No authentication, database schema, API keys, payment processing, or production integrations are included.
