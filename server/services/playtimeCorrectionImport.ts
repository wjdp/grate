import { eq } from "drizzle-orm";
import {
  convertFuzzyDate,
  FuzzyDateError,
  type ResolvedFuzzyDateRange,
  resolveFuzzyDateRange,
} from "#shared/fuzzyDate";
import type {
  CorrectionImportOptions,
  CorrectionsDocument,
  ImportedSession,
} from "#shared/schemas/playtimeCorrections";
import type { PlaytimeProvider } from "#shared/types/PlaytimeSession";
import { db } from "~~/server/database/client";
import {
  epicGame,
  game,
  gogGame,
  type PlaytimeCorrection,
  playtimeCorrection,
  steamGame,
} from "~~/server/database/schema";
import { refreshGameAggregates } from "~~/server/services/gameAggregates";
import { announceGamesChanged } from "~~/server/services/libraryEvents";
import {
  listPlaytimeCorrectionsForRow,
  type ProviderRowRef,
  snapshotsOf,
} from "~~/server/services/playtimeCorrections";
import {
  baselineSnapshot,
  type ObservedDelta,
  observeDeltas,
  type PlaytimeSnapshot,
  snapshotCapacities,
} from "~~/server/services/playtimeTimeline";
import { getSettings } from "~~/server/services/settings";
import { notFound } from "~~/server/utils/serviceError";

const MILLISECONDS_PER_MINUTE = 60_000;

export type ImportPlacement =
  | "baseline"
  | "delta"
  | "manual"
  | "pending"
  | "anchored"
  | "unmatched"
  | "rejected";

export type ImportAction =
  "created" | "updated" | "unchanged" | "kept" | "conflict" | "none";

export interface PlannedWrite {
  snapshotId: number | null;
  minutes: number;
  playedFrom: string;
  playedTo: string;
  note: string | null;
}

export interface PlannedSession {
  sourceRef: string;
  placement: ImportPlacement;
  action: ImportAction;
  write: PlannedWrite | null;
  correctionId: number | null;
  cappedMinutes: number;
  message: string | null;
}

export interface BaselineClaims {
  snapshotId: number;
  capacity: number;
  claimed: number;
  remainder: number;
}

export interface CorrectionImportPlan {
  sessions: PlannedSession[];
  orphaned: { sourceRef: string; correctionId: number }[];
  baseline: BaselineClaims | null;
}

export interface CorrectionImportInput {
  sessions: ImportedSession[];
  documentTimezone: string;
  timezone: string;
  snapshots: PlaytimeSnapshot[];
  corrections: PlaytimeCorrection[];
  options: Omit<CorrectionImportOptions, "dryRun">;
}

type Placed = Pick<
  PlannedSession,
  "placement" | "write" | "cappedMinutes" | "message"
>;

interface PreparedSession {
  session: ImportedSession;
  playedFrom: string;
  playedTo: string;
  resolved: ResolvedFuzzyDateRange;
}

function prepare(
  session: ImportedSession,
  documentTimezone: string,
  timezone: string,
): PreparedSession | string {
  try {
    const playedFrom = convertFuzzyDate(
      session.playedFrom,
      documentTimezone,
      timezone,
    );
    const playedTo = convertFuzzyDate(
      session.playedTo,
      documentTimezone,
      timezone,
    );
    const resolved = resolveFuzzyDateRange(playedFrom, playedTo, timezone);
    return { session, playedFrom, playedTo, resolved };
  } catch (error) {
    if (error instanceof FuzzyDateError) return error.message;
    throw error;
  }
}

function sameWrite(stored: PlaytimeCorrection, write: PlannedWrite): boolean {
  return (
    stored.snapshotId === write.snapshotId &&
    stored.minutes === write.minutes &&
    stored.playedFrom === write.playedFrom &&
    stored.playedTo === write.playedTo &&
    stored.note === write.note
  );
}

function actionFor(
  stored: PlaytimeCorrection | undefined,
  write: PlannedWrite | null,
): ImportAction {
  if (!stored) return write ? "created" : "none";
  if (!write) return "kept";
  if (sameWrite(stored, write)) return "unchanged";
  return stored.editedAt ? "conflict" : "updated";
}

const ACTION_MESSAGES: Partial<Record<ImportAction, string>> = {
  kept: "Already imported; this import would not place it, so the stored correction stays",
  conflict:
    "Edited in grate since it was imported; delete it to take the import's version",
};

// The delta whose window the session's end falls in. Tolerance only widens the
// start: a correction may never end after the store observed it.
function matchingDelta(
  deltas: ObservedDelta[],
  end: Date,
  toleranceMinutes: number,
): ObservedDelta | null {
  const tolerance = toleranceMinutes * MILLISECONDS_PER_MINUTE;
  const candidates = deltas.filter(
    (delta) =>
      delta.endedAfter.getTime() - tolerance <= end.getTime() &&
      end <= delta.endedBefore,
  );
  return (
    candidates.find((delta) => delta.endedAfter <= end) ?? candidates[0] ?? null
  );
}

function overlappingDeltas(
  deltas: ObservedDelta[],
  resolved: ResolvedFuzzyDateRange,
): ObservedDelta[] {
  return deltas.filter(
    (delta) =>
      resolved.earliest < delta.endedBefore &&
      resolved.toEarliest > delta.endedAfter,
  );
}

export function planCorrectionImport(
  input: CorrectionImportInput,
): CorrectionImportPlan {
  const { options } = input;
  const baseline = baselineSnapshot(input.snapshots);
  const deltas = observeDeltas(input.snapshots).filter(
    (delta) => delta.snapshotId !== null,
  );
  const capacities = snapshotCapacities(input.snapshots);
  const latestObservation = input.snapshots.reduce<Date | null>(
    (latest, { timestampEnd }) =>
      latest === null || timestampEnd > latest ? timestampEnd : latest,
    null,
  );

  const documentRefs = new Set(
    input.sessions.map(({ sourceRef }) => sourceRef),
  );
  const storedByRef = new Map(
    input.corrections.flatMap((correction) =>
      correction.sourceRef ? [[correction.sourceRef, correction] as const] : [],
    ),
  );
  const claimed = new Map<number, number>();
  const claim = (snapshotId: number | null, minutes: number) => {
    if (snapshotId === null) return;
    claimed.set(snapshotId, (claimed.get(snapshotId) ?? 0) + minutes);
  };
  const remainingOn = (snapshotId: number) =>
    (capacities.get(snapshotId) ?? 0) - (claimed.get(snapshotId) ?? 0);
  for (const correction of input.corrections) {
    if (!correction.sourceRef || !documentRefs.has(correction.sourceRef)) {
      claim(correction.snapshotId, correction.minutes);
    }
  }

  const rejected = (message: string): Placed => ({
    placement: "rejected",
    write: null,
    cappedMinutes: 0,
    message,
  });

  const writeFor = (
    prepared: PreparedSession,
    snapshotId: number | null,
    minutes: number,
  ): PlannedWrite => ({
    snapshotId,
    minutes,
    playedFrom: prepared.playedFrom,
    playedTo: prepared.playedTo,
    note: prepared.session.note ?? null,
  });

  const unaccounted = (
    prepared: PreparedSession,
    choice: "report" | "manual",
    reported: Placed,
  ): Placed => {
    if (choice === "report") return reported;
    const { minutes } = prepared.session;
    if (minutes === undefined) {
      return rejected("A manual correction needs minutes");
    }
    return {
      placement: "manual",
      write: writeFor(prepared, null, minutes),
      cappedMinutes: 0,
      message: reported.message,
    };
  };

  const placeOnSnapshot = (
    prepared: PreparedSession,
    snapshotId: number,
    placement: "baseline" | "delta",
  ): Placed => {
    const remaining = remainingOn(snapshotId);
    const minutes = prepared.session.minutes ?? remaining;
    if (minutes <= remaining && minutes > 0) {
      return {
        placement,
        write: writeFor(prepared, snapshotId, minutes),
        cappedMinutes: 0,
        message: null,
      };
    }
    const overflow = minutes - Math.max(remaining, 0);
    const capped: Placed = {
      placement,
      write: remaining > 0 ? writeFor(prepared, snapshotId, remaining) : null,
      cappedMinutes: overflow,
      message: `${overflow} minutes beyond what snapshot ${snapshotId} has left to claim`,
    };
    return placement === "baseline"
      ? unaccounted(prepared, options.overflow, capped)
      : capped;
  };

  const place = (prepared: PreparedSession): Placed => {
    const end = prepared.resolved.toEarliest;
    if (latestObservation && end > latestObservation) {
      return {
        placement: "pending",
        write: null,
        cappedMinutes: 0,
        message:
          "Ends after grate's latest poll; import again once the store reports it",
      };
    }
    if (baseline?.id !== undefined && end <= baseline.timestampEnd) {
      if (prepared.session.minutes === undefined) {
        return rejected("Pre-history needs minutes");
      }
      return placeOnSnapshot(prepared, baseline.id, "baseline");
    }
    if (overlappingDeltas(deltas, prepared.resolved).length > 1) {
      return {
        placement: "anchored",
        write: null,
        cappedMinutes: 0,
        message: "Spans several store deltas, which already place it",
      };
    }
    const delta = matchingDelta(deltas, end, options.toleranceMinutes);
    if (delta?.snapshotId != null) {
      return placeOnSnapshot(prepared, delta.snapshotId, "delta");
    }
    return unaccounted(prepared, options.unmatched, {
      placement: "unmatched",
      write: null,
      cappedMinutes: 0,
      message: "No store delta accounts for it",
    });
  };

  const prepared = input.sessions.map((session) => ({
    session,
    prepared: prepare(session, input.documentTimezone, input.timezone),
  }));
  const chronological = [...prepared].sort((left, right) => {
    const leftEnd =
      typeof left.prepared === "string"
        ? 0
        : left.prepared.resolved.toEarliest.getTime();
    const rightEnd =
      typeof right.prepared === "string"
        ? 0
        : right.prepared.resolved.toEarliest.getTime();
    return leftEnd - rightEnd;
  });

  const sessions = chronological.map(
    ({ session, prepared }): PlannedSession => {
      const placed =
        typeof prepared === "string" ? rejected(prepared) : place(prepared);
      const stored = storedByRef.get(session.sourceRef);
      const action = actionFor(stored, placed.write);
      if (action === "kept" || action === "conflict") {
        claim(stored?.snapshotId ?? null, stored?.minutes ?? 0);
      } else if (placed.write) {
        claim(placed.write.snapshotId, placed.write.minutes);
      }
      return {
        sourceRef: session.sourceRef,
        ...placed,
        action,
        correctionId: stored?.id ?? null,
        message: ACTION_MESSAGES[action] ?? placed.message,
      };
    },
  );

  const orphaned = input.corrections.flatMap((correction) =>
    correction.sourceRef && !documentRefs.has(correction.sourceRef)
      ? [{ sourceRef: correction.sourceRef, correctionId: correction.id }]
      : [],
  );

  const baselineClaims =
    baseline?.id === undefined
      ? null
      : {
          snapshotId: baseline.id,
          capacity: baseline.playtimeMinutes,
          claimed: claimed.get(baseline.id) ?? 0,
          remainder: baseline.playtimeMinutes - (claimed.get(baseline.id) ?? 0),
        };

  return { sessions, orphaned, baseline: baselineClaims };
}

function gameIdOfProviderRow(row: ProviderRowRef): number | null {
  const tables = {
    steam: { table: steamGame, column: steamGame.appId },
    gog: { table: gogGame, column: gogGame.gogId },
    epic: { table: epicGame, column: epicGame.epicId },
  } satisfies Record<PlaytimeProvider, unknown>;
  const { table, column } = tables[row.provider];
  return (
    db
      .select({ gameId: table.gameId })
      .from(table)
      .where(eq(column, row.providerId))
      .get()?.gameId ?? null
  );
}

function countBy<T extends string>(values: T[]): Partial<Record<T, number>> {
  const counts: Partial<Record<T, number>> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

export async function importPlaytimeCorrections(
  document: CorrectionsDocument,
  { dryRun, ...options }: CorrectionImportOptions,
  now: Date = new Date(),
) {
  const row: ProviderRowRef = {
    provider: document.game.provider,
    providerId: document.game.providerId,
  };
  const gameId = gameIdOfProviderRow(row);
  if (gameId === null) {
    throw notFound(`No ${row.provider} game ${row.providerId} in the library`);
  }
  const { name } = db
    .select({ name: game.name })
    .from(game)
    .where(eq(game.id, gameId))
    .get() ?? { name: "" };
  const { effectiveTimezone } = await getSettings();

  const plan = planCorrectionImport({
    sessions: document.sessions,
    documentTimezone: document.timezone,
    timezone: effectiveTimezone,
    snapshots: snapshotsOf(row),
    corrections: listPlaytimeCorrectionsForRow(row),
    options,
  });

  const correctionIds = new Map<string, number>();
  if (!dryRun) {
    db.transaction((tx) => {
      for (const session of plan.sessions) {
        if (!session.write) continue;
        if (session.action === "created") {
          const created = tx
            .insert(playtimeCorrection)
            .values({
              ...row,
              ...session.write,
              sourceRef: session.sourceRef,
              createdAt: now,
            })
            .returning({ id: playtimeCorrection.id })
            .get();
          correctionIds.set(session.sourceRef, created.id);
        } else if (session.action === "updated" && session.correctionId) {
          tx.update(playtimeCorrection)
            .set(session.write)
            .where(eq(playtimeCorrection.id, session.correctionId))
            .run();
        }
      }
    });
    announceGamesChanged([gameId]);
    await refreshGameAggregates(gameId);
  }

  return {
    game: { id: gameId, name },
    dryRun,
    sessions: plan.sessions.map(({ write, ...session }) => ({
      ...session,
      snapshotId: write?.snapshotId ?? null,
      minutes: write?.minutes ?? null,
      correctionId:
        correctionIds.get(session.sourceRef) ?? session.correctionId,
    })),
    summary: {
      placement: countBy(plan.sessions.map(({ placement }) => placement)),
      action: countBy(plan.sessions.map(({ action }) => action)),
    },
    orphaned: plan.orphaned,
    baseline: plan.baseline,
  };
}
