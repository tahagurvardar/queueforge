# Security policy

## Supported release

QueueForge `1.0.x` is the supported application release line. The simulation
engine version, IndexedDB schema, persistence records, export envelopes, and
Worker protocols use separate compatibility versions documented in the
architecture.

## Reporting a vulnerability

Use GitHub private vulnerability reporting for confidential reports when it is
available on this repository. If private reporting is unavailable, open a
minimal GitHub issue asking the maintainer to establish a private channel.

Do not include secrets, personal data, private browser records, exported files,
or working exploit payloads in a public issue. QueueForge uses only synthetic
model data and vulnerability reports should do the same.

Relevant concerns include:

- unsafe rendering or script injection;
- bypasses of export formula protection;
- malformed records crossing validation boundaries;
- Worker protocol confusion or stale-result acceptance;
- unintended transmission or disclosure of browser-local data;
- dependency vulnerabilities reachable in the deployed application;
- security-header regressions that break or weaken the documented boundary.

## Browser-local data boundary

Scenarios and run summaries are stored in IndexedDB in one browser profile.
There is no account, server database, cloud backup, telemetry service, or sync.
Clearing site data removes records. Private browsing and storage quotas may
change persistence behavior.

Downloaded JSON and CSV files leave the application boundary. QueueForge cannot
guarantee their confidentiality after download; users are responsible for how
those files are stored or shared.
