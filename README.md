# Studio Precision

Studio Precision is a gym management application for gym administrators, trainers, members, and platform operators. It uses Next.js, TypeScript, and Supabase.

## Development and verification

Install the Node version in `.node-version`, then run:

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run lint
npm.cmd run typecheck
```

The [Integration regression workflow](.github/workflows/integration-regression.yml) runs manually on a standard Windows runner. Its 64 integration scenarios and parent test use synthetic loopback services. The workflow needs no deployed database, credentials, email service, or payment provider. On a suitable Windows development machine, run the same resource-guarded suite with `node scripts/integration-regression.mjs`.

The [Studio Floor asset record](docs/assets/studio-floor.md) describes the illustration and its usage rights.
