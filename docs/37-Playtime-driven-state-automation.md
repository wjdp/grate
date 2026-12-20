---
type: task
status: todo
---

# Playtime-driven state automation

Written 2026-12-20 against `96f021f`, from a review of the production database after three months unattended. Implements phase 1 of the automation rules in [17](17-Product-goals.md); phase 2 (suggested edges) is sketched at the end.

## Problem

States are maintained by hand, and in practice they are not maintained. In `dev.db` (production copy, 2026-12-20):

- 267 state changes at setup (March 2025), 71 in one organise session (September 2026), otherwise 0–3 a month.
- All 22 Playing games have been idle for more than three weeks, from The Pathless (24 Oct 2026) to Thomas Was Alone (Nov 2022). The Playing list says nothing about what is being played.
- The most-played games of the last two months have no state: Brotato (228 min), How They Built the Pyramids (223), Blue Prince (48).
- Satisfactory is Shelved with 178 min in October; Red Dead Redemption 2 is Backlog with 144 min in June 2025.
- Replays with no record: Subnautica (Completed, 1186 min in March 2026, re-marked Completed in August), Frostpunk (Played, 165 min in November).

The query behind these numbers (`Game.lastPlayedAt` against each game's latest `GameStateChange`, doc 17 default thresholds) is a starting point for the dry run below.

## Gap in doc 17

The edge table has no edge out of *no state*. 486 of 817 games are stateless and that is where new purchases and whims land, so the automation as specified misses what is actually being played. Phase 1 adds:

| Edge                | Trigger                                     | Mode      | Default threshold | Suppressed by   |
| ------------------- | ------------------------------------------- | --------- | ----------------- | --------------- |
| _(none)_ → Playing  | Cumulative recent playtime passes threshold | Automatic | ~20 min           | Hidden          |

Update doc 17's table when this lands.

## Phase 1 scope: automatic edges only

| Edge               | Trigger                                        |
| ------------------ | ---------------------------------------------- |
| _(none)_ → Playing | ≥ 20 min within a rolling window (say 7 days)  |
| Backlog → Playing  | Same guard                                     |
| Shelved → Playing  | Same guard, short idle (long idle: phase 2)    |
| Stalled → Playing  | Same guard, short idle (long idle: phase 2)    |
| Ignored → Playing  | Same guard                                     |
| Playing → Stalled  | No playtime for 21 days                        |

Hidden games are never touched. Periodic and the terminal states (Played, Completed, Retired, Abandoned) are never left automatically; playtime on Completed or Played is the replay prompt, phase 2.

## Design

- **Recent playtime comes from the timeline**, not `Game.lastPlayedAt`: sum session minutes from `deriveTimeline` (`server/services/playtimeTimeline.ts`) across the game's provider rows, so corrections count and a 2-minute boot-and-quit does not.
- **Last real play** for the Stalled clock is the end of the latest session over the guard, not the raw `lastPlayedAt`. Resolves the doc 35 follow-up "`lastPlayedAt` lowered by backdated corrections".
- **Where it runs**: a new queueable task `applyStateAutomation`, queued by `queueProviderFollowUps` after every playtime run, plus once daily for the Stalled clock (no playtime event fires when a game goes quiet).
- **Writes go through `setGameState`** (`server/services/games.ts`) so history and merges behave as today.
- **Provenance**: add `GameStateChange.source` (`manual` | `auto`, default `manual`; migration backfills `manual`). Automation never overrides a manual change made after the triggering play: compare against the latest change's timestamp.
- **Settings**: global thresholds (activation minutes, activation window, stall days) on the settings page, stored alongside `User.timezone`. Per-game overrides wait for phase 2.

## Backfill

Turning this on would move ~30 games at once. Instead:

1. Dry-run endpoint/page listing every transition the rules would make today, with the evidence (minutes, last session).
2. User approves the list (all, or per row); applied changes are `source = auto` with the current timestamp.
3. Only then enable the scheduled task.

## Surfaces

- Home page: "Playing" and "You've forgotten these" (Stalled) lists, replacing the current played-but-stateless nudge, which the none → Playing edge makes redundant.
- Game page state history: badge automatic changes.
- Library sidebar counts (doc 31) pick this up for free.

## Testing

- Unit tests for the rule evaluation as a pure function over (state, latest change, sessions, now, settings).
- Service test for the task against the factories in `test/`, including the manual-change-wins and hidden cases.
- Dry run against a copy of `dev.db`; the output should match the lists in Problem above.

## Phase 2 (separate doc when started)

Suggested edges from doc 17 — Stalled → Shelved/Abandoned after ~3 months (Pacific Drive is the first candidate), Periodic detection, the Completed/long-idle replay prompt — plus a suggestions table with dismissals, at most one per game per event, and per-game threshold overrides. The replay prompt is the entry point for playthroughs.

## Unanswered questions

- Activation window: 7 rolling days, or "since the last state change"?
- Should none → Playing be automatic, or a suggestion while the library is mostly stateless?
- Ignored → Playing: doc 17 says playtime trumps the declaration; confirm that still holds for games marked Ignored after a brief try.
