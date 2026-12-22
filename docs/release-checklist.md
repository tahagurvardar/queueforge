# Release checklist

Local:

- [ ] The working tree is clean and the branch is the intended one.
- [ ] `pnpm install --frozen-lockfile` and `pnpm release:check` succeed.
- [ ] `pnpm screenshots` was run, and every image was looked at.
- [ ] `CHANGELOG.md` describes the release.

Remote, each step needs a decision by the maintainer:

- [ ] Push the branch. CI succeeds on Windows and Linux.
- [ ] Merge into `main`.
- [ ] Create a Vercel preview from that commit. Check all pages, a saved run
      after a reload, exports, the version 1 records of an existing browser
      profile, the security headers and the console.
- [ ] Promote the preview. Keep the previous deployment for a rollback.
- [ ] Tag the release and publish its notes.
