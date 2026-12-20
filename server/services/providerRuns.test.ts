import { beforeEach, describe, expect, it } from "vitest";
import { db } from "~~/server/database/client";
import { providerRun } from "~~/server/database/schema";
import {
  PROVIDER_RUN_RETENTION_DAYS,
  providerRunSummaries,
  recordProviderRun,
} from "~~/server/services/providerRuns";
import { flushDb } from "~~/test/db";

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-20T02:00:00Z");
const daysBefore = (days: number) => new Date(now.getTime() - days * DAY_MS);

function run(
  provider: "steam" | "gog" | "epic",
  startedAt: Date,
  outcome: "ok" | "failed" | "skipped" = "ok",
) {
  recordProviderRun({
    provider,
    taskName: "recordPlaytimes",
    startedAt,
    finishedAt: startedAt,
    outcome,
    error: outcome === "failed" ? "Error: boom" : null,
  });
}

describe("providerRuns", () => {
  beforeEach(() => {
    flushDb();
  });

  it("prunes a provider's runs older than the retention window", () => {
    run("steam", daysBefore(PROVIDER_RUN_RETENTION_DAYS + 1));
    run("gog", daysBefore(PROVIDER_RUN_RETENTION_DAYS + 1));
    run("steam", now);

    const kept = db
      .select({ provider: providerRun.provider })
      .from(providerRun)
      .all();
    expect(kept).toStrictEqual([{ provider: "gog" }, { provider: "steam" }]);
  });

  it("summarises the latest run and latest success per provider", () => {
    run("steam", daysBefore(2));
    run("steam", daysBefore(1), "failed");
    run("gog", daysBefore(1));

    const summaries = providerRunSummaries();

    expect(summaries.steam.lastRun?.outcome).toBe("failed");
    expect(summaries.steam.lastSuccess?.startedAt).toStrictEqual(daysBefore(2));
    expect(summaries.gog.lastRun?.outcome).toBe("ok");
    expect(summaries.epic).toStrictEqual({ lastRun: null, lastSuccess: null });
  });
});
