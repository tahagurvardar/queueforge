# Security policy

## Supported release

The latest release is supported. Version `1.0.0` depends on a Next.js release
with known critical vulnerabilities; version `2.0.0` replaces it.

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
- security-header regressions that break or weaken the documented boundary;
- requests from other websites or machines that the local service accepts.

## Local service

The optional service in `apps/server` has no login. It protects itself by
refusing every address that is not loopback, unknown host names, page origins
that are not configured, and bodies that are not JSON. Every program that runs on
the same computer can still use it. Never forward its port or put it behind a
public proxy.

Its database is an unencrypted file with the rights of the user who starts it.

## Browser-local data boundary

Scenarios and run summaries are stored in IndexedDB in one browser profile.
There is no account, cloud backup, telemetry service, or sync.
Clearing site data removes records. Private browsing and storage quotas may
change persistence behavior.

Downloaded JSON and CSV files leave the application boundary. QueueForge cannot
guarantee their confidentiality after download; users are responsible for how
those files are stored or shared.
