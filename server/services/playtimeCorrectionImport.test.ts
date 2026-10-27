process.env.TZ = "UTC";

import { beforeEach, describe, expect, it } from "vitest";
import type {
  CorrectionsDocument,
  ImportedSession,
} from "#shared/schemas/playtimeCorrections";
import type { PlaytimeCorrection } from "~~/server/database/schema";
import {
  type CorrectionImportInput,
  importPlaytimeCorrections,
  planCorrectionImport,
} from "~~/server/services/playtimeCorrectionImport";
import {
  listPlaytimeCorrections,
  updatePlaytimeCorrection,
} from "~~/server/services/playtimeCorrections";
import type { PlaytimeSnapshot } from "~~/server/services/playtimeTimeline";
import { flushDb } from "~~/test/db";
import {
  CYBERPUNK_SESSIONS,
  CYBERPUNK_SNAPSHOTS,
  SATISFACTORY_SESSIONS,
  SATISFACTORY_SNAPSHOTS,
} from "~~/test/fixtures/corrections";
import {
  createSteamGame,
  createSteamGamePlaytime,
} from "~~/test/fixtures/game";

const LONDON = "Europe/London";
const REPORT_EVERYTHING = {
  overflow: "report",
  unmatched: "report",
  toleranceMinutes: 30,
} as const;

function plan(overrides: Partial<CorrectionImportInput>) {
  return planCorrectionImport({
    sessions: [],
    documentTimezone: LONDON,
    timezone: LONDON,
    snapshots: [],
    corrections: [],
    options: REPORT_EVERYTHING,
    ...overrides,
  });
}

function bySourceRef(result: ReturnType<typeof plan>) {
  return Object.fromEntries(
    result.sessions.map((session) => [session.sourceRef, session]),
  );
}

function stored(
  overrides: Partial<PlaytimeCorrection> & { id: number },
): PlaytimeCorrection {
  return {
    provider: "steam",
    providerId: 526870,
    snapshotId: null,
    minutes: 1,
    playedFrom: "2024-07-01",
    playedTo: "2024-07-01",
    note: null,
    sourceRef: null,
    createdAt: new Date("2026-10-27T00:00:00Z"),
    editedAt: null,
    ...overrides,
  };
}

const [ALPHA, ONE_POINT_OH, LIVE] = SATISFACTORY_SESSIONS as [
  ImportedSession,
  ImportedSession,
  ImportedSession,
];
const [PREHISTORY, FIRST_EVENING, SECOND_EVENING, THIRD_EVENING] =
  CYBERPUNK_SESSIONS as [
    ImportedSession,
    ImportedSession,
    ImportedSession,
    ImportedSession,
  ];

// Ends in a window where GOG's total never moved.
const LOST = {
  ...FIRST_EVENING,
  playedFrom: "2026-08-31T02:00~",
  playedTo: "2026-08-31T03:00",
};

describe("planCorrectionImport", () => {
  describe("Satisfactory on Steam", () => {
    const result = plan({
      sessions: SATISFACTORY_SESSIONS,
      snapshots: SATISFACTORY_SNAPSHOTS,
    });
    const sessions = bySourceRef(result);

    it("places play before grate on the baseline", () => {
      expect(sessions[ALPHA.sourceRef]).toMatchObject({
        placement: "baseline",
        action: "created",
        write: { snapshotId: 52104, minutes: 298 },
      });
      expect(sessions[ONE_POINT_OH.sourceRef]).toMatchObject({
        placement: "baseline",
        write: { snapshotId: 52104, minutes: 248 },
      });
    });

    it("leaves a sitting the store has not reported yet as pending", () => {
      expect(sessions[LIVE.sourceRef]).toMatchObject({
        placement: "pending",
        action: "none",
        write: null,
      });
    });

    it("reports what the baseline has left undated", () => {
      expect(result.baseline).toEqual({
        snapshotId: 52104,
        capacity: 9051,
        claimed: 546,
        remainder: 8505,
      });
    });
  });

  describe("Cyberpunk on GOG", () => {
    const sessions = bySourceRef(
      plan({ sessions: CYBERPUNK_SESSIONS, snapshots: CYBERPUNK_SNAPSHOTS }),
    );

    it("matches each sitting to the delta that reported it", () => {
      expect(sessions[PREHISTORY.sourceRef]).toMatchObject({
        placement: "baseline",
        write: { snapshotId: 7 },
      });
      expect(sessions[FIRST_EVENING.sourceRef]).toMatchObject({
        placement: "delta",
        write: { snapshotId: 45, minutes: 59 },
      });
      expect(sessions[SECOND_EVENING.sourceRef]).toMatchObject({
        placement: "delta",
        write: { snapshotId: 47, minutes: 254 },
      });
      expect(sessions[THIRD_EVENING.sourceRef]).toMatchObject({
        placement: "delta",
        write: { snapshotId: 49, minutes: 202 },
      });
    });
  });

  it("converts minute-precision dates into the server's zone", () => {
    const [session] = plan({
      sessions: [
        {
          ...ALPHA,
          playedFrom: "2024-07-01T17:35~",
          playedTo: "2024-07-01T22:34",
        },
      ],
      documentTimezone: "UTC",
      snapshots: SATISFACTORY_SNAPSHOTS,
    }).sessions;
    expect(session?.write).toMatchObject({
      playedFrom: "2024-07-01T18:35~",
      playedTo: "2024-07-01T23:34",
    });
  });

  it("takes the whole remaining delta when minutes are omitted", () => {
    const [session] = plan({
      sessions: [{ ...FIRST_EVENING, minutes: undefined }],
      snapshots: CYBERPUNK_SNAPSHOTS,
    }).sessions;
    expect(session?.write).toMatchObject({ snapshotId: 45, minutes: 70 });
  });

  it("splits a delta between sittings and caps the one that overflows", () => {
    const sessions = bySourceRef(
      plan({
        sessions: [
          {
            ...FIRST_EVENING,
            sourceRef: "early",
            playedTo: "2026-08-31T21:15",
            minutes: 50,
          },
          { ...FIRST_EVENING, sourceRef: "late", minutes: 50 },
        ],
        snapshots: CYBERPUNK_SNAPSHOTS,
      }),
    );
    expect(sessions.early?.write).toMatchObject({
      snapshotId: 45,
      minutes: 50,
    });
    expect(sessions.late).toMatchObject({
      placement: "delta",
      write: { snapshotId: 45, minutes: 20 },
      cappedMinutes: 30,
    });
  });

  it("never matches a delta observed before the sitting ended", () => {
    const [session] = plan({
      sessions: [{ ...FIRST_EVENING, playedTo: "2026-08-31T21:44" }],
      snapshots: CYBERPUNK_SNAPSHOTS,
    }).sessions;
    expect(session?.placement).toBe("unmatched");
  });

  describe("baseline overflow", () => {
    const huge = { ...PREHISTORY, minutes: 11_400 };

    it("caps at the baseline when reported", () => {
      const [session] = plan({
        sessions: [huge],
        snapshots: CYBERPUNK_SNAPSHOTS,
      }).sessions;
      expect(session).toMatchObject({
        placement: "baseline",
        write: { snapshotId: 7, minutes: 11_336 },
        cappedMinutes: 64,
      });
    });

    it("becomes a manual correction when asked", () => {
      const [session] = plan({
        sessions: [huge],
        snapshots: CYBERPUNK_SNAPSHOTS,
        options: { ...REPORT_EVERYTHING, overflow: "manual" },
      }).sessions;
      expect(session).toMatchObject({
        placement: "manual",
        write: { snapshotId: null, minutes: 11_400 },
      });
    });

    it("leaves unmatched sessions alone", () => {
      const [session] = plan({
        sessions: [LOST],
        snapshots: CYBERPUNK_SNAPSHOTS,
        options: { ...REPORT_EVERYTHING, overflow: "manual" },
      }).sessions;
      expect(session?.placement).toBe("unmatched");
    });
  });

  describe("unmatched sessions", () => {
    it("are reported by default", () => {
      const [session] = plan({
        sessions: [LOST],
        snapshots: CYBERPUNK_SNAPSHOTS,
      }).sessions;
      expect(session).toMatchObject({ placement: "unmatched", write: null });
    });

    it("become manual corrections when asked", () => {
      const [session] = plan({
        sessions: [LOST],
        snapshots: CYBERPUNK_SNAPSHOTS,
        options: { ...REPORT_EVERYTHING, unmatched: "manual" },
      }).sessions;
      expect(session).toMatchObject({
        placement: "manual",
        write: { snapshotId: null, minutes: 59 },
      });
    });
  });

  it("skips a Steam sitting already spread over several deltas", () => {
    const snapshots: PlaytimeSnapshot[] = [
      ...SATISFACTORY_SNAPSHOTS,
      {
        id: 52300,
        timestampStart: new Date("2026-10-27T22:00:01Z"),
        timestampEnd: new Date("2026-10-27T23:00:02Z"),
        playtimeMinutes: 9153,
      },
    ];
    const [session] = plan({ sessions: [LIVE], snapshots }).sessions;
    expect(session).toMatchObject({ placement: "anchored", write: null });
  });

  it("rejects pre-history without minutes", () => {
    const [session] = plan({
      sessions: [{ ...ALPHA, minutes: undefined }],
      snapshots: SATISFACTORY_SNAPSHOTS,
    }).sessions;
    expect(session).toMatchObject({ placement: "rejected", write: null });
  });

  it("rejects a time that never happened in the document's zone", () => {
    const [session] = plan({
      sessions: [
        {
          ...ALPHA,
          playedFrom: "2024-03-31T01:30",
          playedTo: "2024-03-31T02:00",
        },
      ],
      snapshots: SATISFACTORY_SNAPSHOTS,
    }).sessions;
    expect(session).toMatchObject({
      placement: "rejected",
      message: expect.stringContaining("does not exist"),
    });
  });

  describe("against corrections already stored", () => {
    const imported = stored({
      id: 1,
      sourceRef: ALPHA.sourceRef,
      snapshotId: 52104,
      minutes: 298,
      playedFrom: ALPHA.playedFrom,
      playedTo: ALPHA.playedTo,
    });

    it("leaves an identical import unchanged", () => {
      const [session] = plan({
        sessions: [ALPHA],
        snapshots: SATISFACTORY_SNAPSHOTS,
        corrections: [imported],
      }).sessions;
      expect(session).toMatchObject({ action: "unchanged", correctionId: 1 });
    });

    it("updates a changed import", () => {
      const [session] = plan({
        sessions: [{ ...ALPHA, minutes: 300 }],
        snapshots: SATISFACTORY_SNAPSHOTS,
        corrections: [imported],
      }).sessions;
      expect(session).toMatchObject({
        action: "updated",
        correctionId: 1,
        write: { minutes: 300 },
      });
    });

    it("refuses to overwrite a correction edited in grate", () => {
      const [session] = plan({
        sessions: [{ ...ALPHA, minutes: 300 }],
        snapshots: SATISFACTORY_SNAPSHOTS,
        corrections: [
          { ...imported, editedAt: new Date("2026-10-28T00:00:00Z") },
        ],
      }).sessions;
      expect(session).toMatchObject({ action: "conflict", correctionId: 1 });
    });

    it("keeps a correction the import would no longer place", () => {
      const [session] = plan({
        sessions: [{ ...ALPHA, minutes: undefined }],
        snapshots: SATISFACTORY_SNAPSHOTS,
        corrections: [imported],
      }).sessions;
      expect(session).toMatchObject({ action: "kept", correctionId: 1 });
    });

    it("reports stored imports missing from the document", () => {
      const result = plan({
        sessions: [ONE_POINT_OH],
        snapshots: SATISFACTORY_SNAPSHOTS,
        corrections: [imported],
      });
      expect(result.orphaned).toEqual([
        { sourceRef: ALPHA.sourceRef, correctionId: 1 },
      ]);
    });

    it("counts other corrections against the capacity", () => {
      const [session] = plan({
        sessions: [{ ...FIRST_EVENING, sourceRef: "new" }],
        snapshots: CYBERPUNK_SNAPSHOTS,
        corrections: [
          stored({ id: 2, provider: "gog", snapshotId: 45, minutes: 60 }),
        ],
      }).sessions;
      expect(session).toMatchObject({
        write: { snapshotId: 45, minutes: 10 },
        cappedMinutes: 49,
      });
    });
  });
});

describe("importPlaytimeCorrections", () => {
  beforeEach(async () => {
    await flushDb();
  });

  function satisfactory() {
    const steam = createSteamGame({ appId: 526870, name: "Satisfactory" });
    for (const snapshot of SATISFACTORY_SNAPSHOTS) {
      createSteamGamePlaytime({
        steamAppId: steam.appId,
        timestampStart: snapshot.timestampStart,
        timestampEnd: snapshot.timestampEnd,
        playtimeForever: snapshot.playtimeMinutes,
      });
    }
    return steam;
  }

  function document(sessions = SATISFACTORY_SESSIONS): CorrectionsDocument {
    return {
      schema: "grate.playtime-corrections/1",
      timezone: LONDON,
      game: { provider: "steam", providerId: 526870 },
      sessions,
    };
  }

  const apply = { ...REPORT_EVERYTHING, dryRun: false };

  it("writes nothing on a dry run", async () => {
    const steam = satisfactory();
    const result = await importPlaytimeCorrections(document(), {
      ...apply,
      dryRun: true,
    });
    expect(result.summary.action).toEqual({ created: 2, none: 1 });
    expect(await listPlaytimeCorrections(steam.gameId)).toEqual([]);
  });

  it("creates corrections and is idempotent", async () => {
    const steam = satisfactory();
    const first = await importPlaytimeCorrections(document(), apply);
    expect(first.game).toEqual({ id: steam.gameId, name: "Satisfactory" });
    expect(first.summary.placement).toEqual({ baseline: 2, pending: 1 });

    const second = await importPlaytimeCorrections(document(), apply);
    expect(second.summary.action).toEqual({ unchanged: 2, none: 1 });
    expect(await listPlaytimeCorrections(steam.gameId)).toHaveLength(2);
  });

  it("refuses to overwrite a correction edited since import", async () => {
    const steam = satisfactory();
    const first = await importPlaytimeCorrections(document(), apply);
    const correctionId = first.sessions.find(
      ({ sourceRef }) => sourceRef === ALPHA.sourceRef,
    )?.correctionId;
    await updatePlaytimeCorrection(steam.gameId, correctionId ?? 0, {
      note: "Edited by hand",
    });

    const second = await importPlaytimeCorrections(
      document([{ ...ALPHA, minutes: 300 }]),
      apply,
    );
    expect(second.sessions[0]).toMatchObject({ action: "conflict" });
    const corrections = await listPlaytimeCorrections(steam.gameId);
    expect(corrections.find(({ id }) => id === correctionId)).toMatchObject({
      minutes: 298,
      note: "Edited by hand",
    });
  });

  it("rejects a provider row that is not in the library", async () => {
    await expect(
      importPlaytimeCorrections(document(), apply),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
