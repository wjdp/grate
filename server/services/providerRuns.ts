import { and, desc, eq, lt } from "drizzle-orm";
import { PROVIDER_IDS, type ProviderId } from "#shared/tasks";
import { db } from "~~/server/database/client";
import {
  type NewProviderRun,
  type ProviderRun,
  providerRun,
} from "~~/server/database/schema";

export const PROVIDER_RUN_RETENTION_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

export function recordProviderRun(run: NewProviderRun) {
  const cutoff = new Date(
    run.startedAt.getTime() - PROVIDER_RUN_RETENTION_DAYS * DAY_MS,
  );
  db.transaction((tx) => {
    tx.insert(providerRun).values(run).run();
    tx.delete(providerRun)
      .where(
        and(
          eq(providerRun.provider, run.provider),
          lt(providerRun.startedAt, cutoff),
        ),
      )
      .run();
  });
}

export interface ProviderRunSummary {
  lastRun: ProviderRun | null;
  lastSuccess: ProviderRun | null;
}

function latestRun(provider: ProviderId, outcome?: ProviderRun["outcome"]) {
  return (
    db
      .select()
      .from(providerRun)
      .where(
        and(
          eq(providerRun.provider, provider),
          outcome ? eq(providerRun.outcome, outcome) : undefined,
        ),
      )
      .orderBy(desc(providerRun.startedAt))
      .limit(1)
      .get() ?? null
  );
}

export function providerRunSummaries(): Record<ProviderId, ProviderRunSummary> {
  return Object.fromEntries(
    PROVIDER_IDS.map((provider) => [
      provider,
      { lastRun: latestRun(provider), lastSuccess: latestRun(provider, "ok") },
    ]),
  ) as Record<ProviderId, ProviderRunSummary>;
}
