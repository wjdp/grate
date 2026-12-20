---
type: task
status: todo
---

# Provider fault banners

Scaffold written 2026-09-02. Motivated by the Steam auth incident recorded in [32](32-Steam-auth-after-the-hijack-flag.md): an unattended instance must not lose Steam syncing silently. Applies to every provider.

## Problem

- Provider auth breaks quietly: Epic already throws "refresh token has expired, reconnect your Epic account" from `server/providers/epic/service.ts`, GOG can do the same, Steam's fault is a missing or invalid API key (not the web session — expiry of the optional web session is shown only on the Steam provider page, per [32](32-Steam-auth-after-the-hijack-flag.md)). Today the only trace is the failed task in the tasks page and the server log.
- The instance runs for months without anyone opening the providers page. The timeline stops accruing and nobody notices until they look.
- Need one global surface: a banner in the app shell whenever a provider is in a fault state, linking to the fix.

## Sketch (to flesh out)

- **Fault model**: per-provider state derived on request, not stored: `ok | expiring | expired | erroring`. `expiring`/`expired` from token expiry columns; `erroring` from the last N `ProviderRun` rows for that provider failing (`server/services/providerRuns.ts`, added 2026-12-20; the providers page already shows the last successful sync from it). Lives in `server/providers/health.ts` beside `server/providers/jobs.ts`, exposed as `GET /api/providers/health`.
- **Banner**: `AppProviderFaultBanner` in the default layout above page content, one line per faulted provider, severity colour, link to `/providers/<id>`. Dismiss per fault key (`provider:state:expiresAt`) in local storage so a known fault does not nag but a new one does.
- **Providers page**: same data drives the per-provider status chips, replacing ad-hoc `hasApiKey`/expiry text.
- **Refresh**: fetch on layout mount and after any provider task finishes (task SSE already reaches the client via `AppTaskIndicator`).
- Not in scope: email/push notifications, per-game faults, store outages that are not auth.

## Open items

- Thresholds: what counts as `expiring` per provider (Steam 14 days per doc 28; Epic/GOG token lifetimes to check).
- Dismiss UX: local storage vs a `UserSettings` row.
