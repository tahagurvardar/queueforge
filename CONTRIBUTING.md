# Contributing

## Prerequisites

- Node.js 24
- pnpm 11.9.0

Install exactly from the lockfile:

```bash
pnpm install --frozen-lockfile
```

Work on a focused branch. Do not commit `.env` files, `.vercel` state, test
artifacts, browser downloads, build output, or generated failure screenshots.

## Engineering boundary

`packages/sim-core` is the sole authority for simulated time, workload
generation, state transitions, scheduling, events, metrics, and statistics. Browser code
may adapt, project, persist, replay, or display engine outputs but must not
reimplement simulation semantics on the main thread.

Any engine change requires deterministic fixtures and proof that batch size,
pause/resume cadence, and presentation speed do not alter results. Engine 1 is
frozen. A change that alters a stored digest of engine 2 needs a new engine
version. Never regenerate a digest to make a test pass.

## Checks

Use focused tests while working, then run:

```bash
pnpm release:check
```

Regenerate portfolio screenshots only when intentional:

```bash
pnpm screenshots
```

Review the complete diff and ensure generated images are purposeful before
requesting review.
