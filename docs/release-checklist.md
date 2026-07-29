# QueueForge release checklist

- [ ] Confirm the release branch and working tree are understood.
- [ ] Run `pnpm install --frozen-lockfile`.
- [ ] Run `pnpm release:check`.
- [ ] Regenerate and visually review `pnpm screenshots`.
- [ ] Confirm no generated failure artifacts, secrets, or `.vercel` state.
- [ ] Create a Vercel preview from the audited commit.
- [ ] Verify all public routes, security headers, Workers, IndexedDB reload,
      replay, comparison fairness, and Blob exports on the preview.
- [ ] Confirm `NEXT_PUBLIC_APP_URL` only when the production canonical origin is
      known.
- [ ] Merge the audited branch into `main`.
- [ ] Promote the verified preview or deploy the exact audited commit to
      production.
- [ ] Re-run production route and browser checks.
- [ ] Tag `v1.0.0` and publish the GitHub release.
- [ ] Record the previous production deployment as the rollback reference.
