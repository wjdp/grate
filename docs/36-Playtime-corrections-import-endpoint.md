---
type: task
status: in-progress
---

# Playtime corrections import endpoint

Written 2026-10-27 against `7e6a8e3`. Step 1 of [34](34-Generating-and-importing-corrections.md), over the model in [35](35-Playtime-corrections.md). Revises 34's import design now that two generators exist.

## Evidence from two games

| | Cyberpunk 2077 | Satisfactory |
| --- | --- | --- |
| Store | GOG via Heroic | Steam |
| Generator | `tmp/cyberpunk-save-sessions-merged.py` | `tmp/satisfactory-save-sessions.py` |
| Sessions | 126 imported: 105 on snapshots (baseline or delta), 21 manual | 72: 71 baseline, 1 still in progress |
| Baseline | Overflowed: 18 sessions (2885 min) beyond GOG's total, stored as manual with `[exceeds GOG baseline]` | Fits: 8856 of 9051 min, 195 undated |
| Present-day play | Heroic lost sessions; GOG never saw them | Steam reports hourly while running; the live sitting already spans two snapshot windows |

What this changes from 34:

- **Generators should not know grate.** Both scripts hard-code a grate game id, read `dev.db` for snapshots and decide `claim` themselves. All of that moves server-side; the document identifies the game by provider row only.
- **`kind` is derivable.** Whether a session goes to the baseline, a delta, or nowhere follows from its `playedTo` against the snapshots. Drop `kind`; the user's decisions (whether unmatched sessions and baseline overflow become manual corrections) become request options.
- **Baseline overflow is real**, not hypothetical. Cyberpunk needed it as manual; capping would have lost 48 h.
- **"Pending" is a third outcome**: a session ending after grate's latest poll is not unmatched, the store just hasn't reported yet.
- **Steam sessions can span several deltas** while the game runs. Corrections target single deltas (35), and the store has already placed that play, so these are skipped.
- **Cyberpunk is finished.** Its 126 rows predate `sourceRef` and stay as they are; no adoption, no re-run. Its document survives only as a test fixture.

## Document: `grate.playtime-corrections/1`

```
{
  schema: "grate.playtime-corrections/1",
  generator, generatedAt,
  timezone:  IANA zone the session datetimes are written in
  game:      { provider: "steam" | "gog" | "epic", providerId: string }
  sessions: [{
    sourceRef:   stable id from the evidence, unique within the document
    playedFrom, playedTo:  fuzzy dates (35)
    minutes?:    evidence's own figure; omitted = take the whole delta
    note?:       stored on the correction
  }]
}
```

- Zod schema in `shared/schemas/playtimeCorrections.ts`. Unknown top-level and per-session keys are allowed and ignored, so generators keep their `method`, `totals`, `saves` etc. for humans.
- `timezone` is required. Minute-precision dates are converted to the server's effective timezone; date, month and year precision are kept as written (a calendar date has no meaningful offset).
- No `grateGameId`. The game is resolved from `(provider, providerId)`; unknown row → 404.

## Endpoint

`POST /api/playtime-corrections/import?dryRun=true`, body is the document itself, so `curl --data @satisfactory.json` works without a wrapper.

Options as query parameters:

- `dryRun` (default `false`).
- `overflow=report|manual` (default `report`). `manual` turns minutes beyond the baseline's capacity into manual corrections (`snapshotId` null). Overflow means the store lost pre-history or the saves over-count; matching can't cause it.
- `unmatched=report|manual` (default `report`). `manual` turns unmatched sessions into manual corrections. Right when the store lost the session (Heroic); double-counts when matching failed (late arrival beyond tolerance), so check the dry run first.
- Cyberpunk would have imported with both `manual`, Satisfactory with the defaults.
- `toleranceMinutes` (default 30).

## Matching

`planCorrectionImport` in `server/services/playtimeCorrectionImport.ts` is pure: sessions, snapshots, stored corrections, options and timezones in, a plan out. Sessions are converted to the server's zone, then placed in `playedTo` order. Each gets a **placement** (where the evidence puts it) and an **action** (what happens to the stored row).

Placement, first rule that applies, all on `playedTo`'s earliest instant:

1. **`rejected`**: a date that won't resolve (e.g. inside a DST gap), or pre-history / manual with no `minutes`.
2. **`pending`**: after the latest snapshot's `timestampEnd`. Re-import later.
3. **`baseline`**: at or before the baseline row's `timestampEnd`. Capacity is the baseline total less what is already claimed. Minutes past it are `cappedMinutes` (the correction takes what is left); with `overflow=manual` the whole session becomes `manual` instead, so one session stays one row.
4. **`anchored`**: the span overlaps more than one positive delta window. Nothing written.
5. **`delta`**: inside `[windowStart − tolerance, windowEnd]` of a positive delta. Tolerance only widens the start: a correction may never end after the store observed it. Several sessions split a delta; past capacity is capped. Omitted minutes take the whole remainder.
6. **`unmatched`**, or `manual` with `unmatched=manual`.

The planner enforces the same invariants as `assertPlacementIsPossible` (capacity, not after the observation, not in the future), so writes skip it.

Action, against a stored row with the same `sourceRef`:

| Stored row | Plan writes | Action |
| --- | --- | --- |
| none | yes / no | `created` / `none` |
| any | no | `kept`: never deleted by a later import |
| same values | yes | `unchanged` |
| different, `editedAt` set | yes | `conflict`: left as is |
| different | yes | `updated` |

Stored corrections without a `sourceRef`, or whose `sourceRef` is not in the document, count against capacity; the latter are also listed as `orphaned`, never deleted.

## Response

```
{
  game: { id, name },
  dryRun,
  sessions: [{ sourceRef, placement, action, snapshotId, minutes, cappedMinutes, correctionId, message }],
  summary: { placement: { [placement]: count }, action: { [action]: count } },
  orphaned: [{ sourceRef, correctionId }],
  baseline: { snapshotId, capacity, claimed, remainder } | null
}
```

Apply runs in one transaction; aggregates refresh once afterwards.

## Schema change

Migration `0014` on `PlaytimeCorrection`:

- `sourceRef text`, nullable, unique index on `(provider, providerId, sourceRef)`. Form-created corrections keep it null.
- `editedAt integer`, nullable, set by the PATCH endpoint only. Import never overwrites a row with `editedAt`; it reports `conflict`. To take the import's version, delete the row and re-import.

Evidence stays in `note`; no JSON column.

## Work

1. Migration and Drizzle schema for `sourceRef` and `editedAt`; PATCH sets `editedAt`.
2. Document schema, fuzzy datetime timezone conversion (in `shared/fuzzyDate`).
3. `planCorrectionImport` with tests per outcome. Fixtures in `test/fixtures/corrections.ts`, real sessions from both documents against snapshot rows copied from `dev.db`. Cyberpunk (GOG deltas, baseline 11336) exercises delta matching, splits and overflow; Satisfactory (baseline 9051 bounded at `2024-10-25T20:36:52Z`, delta +30 on `2026-10-27`) exercises baseline fill and `pending`.
4. Apply step and endpoint; reuse `snapshotsOf` / `providerRowsOf` from `playtimeCorrections.ts`.
5. Rewrite `tmp/satisfactory-save-sessions.py` to emit v1: drop DB reads, `grateGameId`, `claim`, `storeMinutes`. Delete `tmp/import-corrections.py`. The Cyberpunk generators are left alone.
6. Dry-run the Satisfactory document against a migrated copy of `dev.db`: 71 `baseline` (8856 of 9051 min, 195 undated), and tonight's sitting `anchored`, since Steam had reported it across the 22:00 and 23:00 polls by then.

Out of scope, per 34: in-app paste, CLI, MCP, moving generators into `bin/parsers/`.
