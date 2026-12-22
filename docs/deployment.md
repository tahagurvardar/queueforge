# Deployment

```mermaid
flowchart LR
  subgraph anywhere["Host for Next.js, for example Vercel"]
    PAGES["Next.js pages"]
  end
  subgraph user["The computer of the user"]
    BROWSER["Browser<br/>engine in Web Workers<br/>IndexedDB"]
    subgraph optional["Optional local service, loopback only"]
      API["API process"]
      WORKER["Worker processes<br/>one thread per job"]
      DB[("SQLite file")]
    end
    LOCALPAGES["Next.js pages<br/>started locally"]
  end
  PAGES --> BROWSER
  LOCALPAGES --> BROWSER
  BROWSER -. "only from local pages" .-> API
  API --> DB
  WORKER --> DB
```

| Part            | Where it can run                      | State                                               |
| --------------- | ------------------------------------- | --------------------------------------------------- |
| Pages           | Vercel Hobby, or any host for Next.js | Version 1.0.0 is public. Version 2 is not deployed. |
| API and workers | The computer of the user              | Works, tested on Windows and Linux                  |
| API and workers | A server on the internet              | **Not supported.** They have no login.              |

The public pages are complete without the service. Their Content Security
Policy does not even allow a connection to it.

## Pages on Vercel

- Framework preset: Next.js
- Root directory: `apps/web`, with access to files outside it
- Build command: `pnpm --dir ../.. build`
- Install command and output directory: the defaults
- Node.js: 24

The build command compiles the workspace packages first. A `vercel.json` is not
needed. No secret and no paid feature is used. Never commit `.vercel/`.

`NEXT_PUBLIC_APP_URL` is the public address for metadata, for example
`https://queueforge-five.vercel.app`. It must be an origin without a path. When
it is missing, a Vercel build uses the address that Vercel provides.

To release: create a preview from the audited commit, go through the
[release checklist](release-checklist.md), then promote that preview. To roll
back, promote the previous deployment.

GitHub Actions deploys nothing and holds no Vercel secret.

## What hosting the service would need

This is a list of missing work, not an instruction.

1. **Login and separation of users.** Today everyone who reaches the API can
   read and delete everything. The server therefore refuses to listen on
   anything but a loopback address.
2. **TLS** and rate limits per user.
3. **Permanent processes.** The worker polls and renews leases for as long as it
   runs. Vercel Functions end after a time limit and cannot replace it. A
   virtual machine or a container that keeps running can.
4. **A persistent local disk** for SQLite, with backups. Network file systems do
   not support the write-ahead log.
5. **PostgreSQL** instead of SQLite as soon as workers run on several machines.
   Implement the `Store` interface in `apps/server/src/store.ts` for it.

Operating the local service is described in [operations.md](operations.md).
