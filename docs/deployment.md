# Vercel deployment readiness

QueueForge is compatible with Vercel Hobby and needs no paid feature, database,
external storage, server secret, or runtime simulation function.

## Project configuration

Import or link the GitHub repository explicitly and create or reuse a project
named `queueforge`.

- Framework preset: Next.js
- Project root directory: `apps/web`
- Package manager: pnpm, detected from the repository lockfile
- Install command: use the Vercel monorepo default
- Build command: `pnpm --dir ../.. build`
- Output directory: use the Next.js default
- Node.js: 24 is used by CI; the repository supports Node.js 22+

The web package consumes `@queueforge/sim-core` through the pnpm workspace.
Vercel's monorepo install must retain access to the repository root and
`packages/sim-core`. The repository-root build command compiles that workspace
package before the web application, including in a clean Git deployment where
no local `dist` output exists. A committed `vercel.json` is unnecessary and
could conflict with project-level root detection.

`.vercel/` is ignored. Never commit `.vercel/project.json`, tokens, organization
IDs, project IDs, or local CLI state.

## Canonical URL

`NEXT_PUBLIC_APP_URL` is public metadata, not a secret. Set it only after the
final production origin is known:

```text
NEXT_PUBLIC_APP_URL=https://queueforge-five.vercel.app
```

The parser accepts only absolute HTTP(S) origins without credentials, paths,
queries, or fragments. When the explicit value is absent or invalid, a Vercel build uses
`VERCEL_PROJECT_PRODUCTION_URL`, then its current `VERCEL_URL`; only non-Vercel
builds fall back to `http://localhost:3000`. Malformed values cannot create
invalid metadata.

## Final release workflow

1. Verify Vercel CLI authentication and the intended personal/team scope.
2. Link the repository and project explicitly; confirm `apps/web` as the root.
3. Create a preview deployment from the audited release commit.
4. Verify the preview routes, metadata, headers, Workers, IndexedDB reload,
   exports, responsive layouts, and browser console.
5. Set the production `NEXT_PUBLIC_APP_URL` after the canonical origin exists.
6. Promote the exact verified preview when possible, or perform a production
   deployment from the same audited commit.
7. Verify production again and retain the previous deployment as the rollback
   reference.

There is deliberately no deployment job or Vercel secret in GitHub Actions.
