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

Pure planner, `planCorrectionImport(document, snapshots, existingCorrections, settings, now)`, returns one outcome per session. No DB access, so it is tested directly. Sessions are processed in `playedTo` order.

1. **Existing.** Same `(provider, providerId, sourceRef)` already stored → `unchanged` if the placement matches what the plan would produce; `conflict` if it differs and the row has been edited in the form (`editedAt` set), nothing written; otherwise `updated`.
2. **Pending.** `playedTo` latest bound after the latest snapshot's `timestampEnd` → `pending`, nothing written. Re-import later.
3. **Baseline.** `playedTo` latest bound at or before the baseline row's `timestampEnd` → baseline correction. Capacity is the baseline total less what is already claimed; overflow is `capped` (minutes reduced, shortfall reported) or, with `overflow=manual`, the overflow minutes become a manual correction alongside it.
4. **Several deltas.** Session span overlaps more than one positive delta's window → `anchored`, nothing written.
5. **One delta.** `playedTo` inside `[windowStart − tolerance, windowEnd + tolerance]` of exactly one positive delta → correction on that row. Several sessions on one row split it; `minutes` summing past capacity → `capped`. Omitted minutes → whole remaining capacity.
6. **Nothing.** → `unmatched`, or a manual correction with `unmatched=manual`.

Validation (`assertPlacementIsPossible`) still runs on every write; a failure is `rejected` with its message, and the rest of the import continues.

Documents' `sourceRef`s that are stored but absent from this import are reported as `orphaned`, never deleted.

## Response

```
{
  game: { id, name },
  dryRun,
  outcomes: [{ sourceRef, outcome, snapshotId, minutes, cappedMinutes?, correctionId?, message? }],
  summary: { [outcome]: count },
  baseline: { snapshotId, capacity, claimed, remainder }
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
3. `planCorrectionImport` with tests per outcome. Fixtures in `test/fixtures/corrections/`, hand-converted to v1 from trimmed copies of both documents, against snapshot rows copied from `dev.db`. Cyberpunk (GOG deltas, baseline 11336) exercises delta matching, splits and overflow; Satisfactory (baseline 9051 bounded at `2024-10-25T20:36:52Z`, delta +30 on `2026-10-27`) exercises baseline fill and `pending`.
4. Apply step and endpoint; reuse `snapshotsOf` / `providerRowsOf` from `playtimeCorrections.ts`.
5. Rewrite `tmp/satisfactory-save-sessions.py` to emit v1: drop DB reads, `grateGameId`, `claim`, `storeMinutes`. Delete `tmp/import-corrections.py`. The Cyberpunk generators are left alone.
6. Dry-run the Satisfactory document against `dev.db`: 71 baseline, 1 `pending`.

Out of scope, per 34: in-app paste, CLI, MCP, moving generators into `bin/parsers/`.
