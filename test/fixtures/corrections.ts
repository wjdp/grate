import type { ImportedSession } from "#shared/schemas/playtimeCorrections";
import type { PlaytimeSnapshot } from "~~/server/services/playtimeTimeline";

function snapshot(
  id: number,
  timestampStart: string | null,
  timestampEnd: string,
  playtimeMinutes: number,
): PlaytimeSnapshot {
  return {
    id,
    timestampStart: timestampStart ? new Date(timestampStart) : null,
    timestampEnd: new Date(timestampEnd),
    playtimeMinutes,
  };
}

// Satisfactory (Steam 526870) as dev.db held it on 2026-10-27: all play before
// grate sits in the baseline, then one live sitting reported hourly.
export const SATISFACTORY_SNAPSHOTS = [
  snapshot(52104, null, "2024-10-25T20:36:52Z", 9051),
  snapshot(353, "2024-10-25T20:36:52Z", "2025-03-24T01:00:02Z", 9051),
  snapshot(50979, "2025-03-24T01:00:02Z", "2026-10-27T21:00:02Z", 9051),
  snapshot(52232, "2026-10-27T21:00:02Z", "2026-10-27T22:00:01Z", 9081),
];

// From tmp/satisfactory-save-sessions.py, written in Europe/London.
export const SATISFACTORY_SESSIONS: ImportedSession[] = [
  {
    sourceRef: "Alpha 1:2024-07-01T23:34",
    playedFrom: "2024-07-01T18:35~",
    playedTo: "2024-07-01T23:34",
    minutes: 298,
  },
  {
    sourceRef: "OnePointOh:2024-10-21T00:05",
    playedFrom: "2024-10-20T19:51~",
    playedTo: "2024-10-21T00:05",
    minutes: 248,
  },
  {
    sourceRef: "OnePointOh:2026-10-27T22:28",
    playedFrom: "2026-10-27T21:16~",
    playedTo: "2026-10-27T22:28",
    minutes: 72,
  },
];

// Cyberpunk 2077 (GOG 1423049311): GOG reports on exit, so each sitting is one
// delta whose window closes at the next poll.
export const CYBERPUNK_SNAPSHOTS = [
  snapshot(7, null, "2026-08-30T14:14:45Z", 11336),
  snapshot(29, "2026-08-30T14:14:45Z", "2026-08-31T20:39:20Z", 11336),
  snapshot(45, "2026-08-31T20:39:20Z", "2026-08-31T20:43:46Z", 11406),
  snapshot(46, "2026-08-31T20:43:46Z", "2026-09-01T01:00:06Z", 11406),
  snapshot(47, "2026-09-01T01:00:06Z", "2026-09-01T01:35:26Z", 11682),
  snapshot(48, "2026-09-01T01:35:26Z", "2026-09-02T00:00:12Z", 11682),
  snapshot(49, "2026-09-02T00:00:12Z", "2026-09-02T01:00:07Z", 11901),
];

// From the Cyberpunk generator, written in Europe/London.
export const CYBERPUNK_SESSIONS: ImportedSession[] = [
  {
    sourceRef: "68b4b81d08e581fa:2026-08-30T02:44",
    playedFrom: "2026-08-29T21:53~",
    playedTo: "2026-08-30T02:44",
    minutes: 291,
  },
  {
    sourceRef: "68b4b81d08e581fa:2026-08-31T21:37",
    playedFrom: "2026-08-31T20:38~",
    playedTo: "2026-08-31T21:37",
    minutes: 59,
  },
  {
    sourceRef: "68b4b81d08e581fa:2026-09-01T02:20",
    playedFrom: "2026-08-31T22:06~",
    playedTo: "2026-09-01T02:20",
    minutes: 254,
  },
  {
    sourceRef: "68b4b81d08e581fa:2026-09-02T01:04",
    playedFrom: "2026-09-01T21:43~",
    playedTo: "2026-09-02T01:04",
    minutes: 202,
  },
];
