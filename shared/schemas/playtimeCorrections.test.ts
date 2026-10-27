import { describe, expect, it } from "vitest";
import {
  correctionImportQuerySchema,
  correctionsDocumentSchema,
} from "./playtimeCorrections";

const document = {
  schema: "grate.playtime-corrections/1",
  generator: "tmp/satisfactory-save-sessions.py",
  timezone: "Europe/London",
  game: { provider: "steam", providerId: "526870" },
  method: { sittingGapMinutes: 10 },
  sessions: [
    {
      sourceRef: "Alpha 1:2024-07-01T23:34",
      playedFrom: "2024-07-01T18:35~",
      playedTo: "2024-07-01T23:34",
      minutes: 298,
      saves: ["Alpha 1_010724-230030.sav"],
    },
  ],
};

describe("correctionsDocumentSchema", () => {
  it("accepts a generator's document, ignoring its extra fields", () => {
    const parsed = correctionsDocumentSchema.parse(document);
    expect(parsed.game).toEqual({ provider: "steam", providerId: 526870 });
    expect(parsed.sessions[0]).not.toHaveProperty("saves");
    expect(parsed).not.toHaveProperty("method");
  });

  it("rejects an unknown timezone", () => {
    expect(
      correctionsDocumentSchema.safeParse({
        ...document,
        timezone: "Mars/Olympus",
      }).success,
    ).toBe(false);
  });

  it("rejects a repeated sourceRef", () => {
    const [session] = document.sessions;
    const result = correctionsDocumentSchema.safeParse({
      ...document,
      sessions: [session, session],
    });
    expect(result.success).toBe(false);
  });
});

describe("correctionImportQuerySchema", () => {
  it("defaults to applying and reporting everything unaccounted", () => {
    expect(correctionImportQuerySchema.parse({})).toEqual({
      dryRun: false,
      overflow: "report",
      unmatched: "report",
      toleranceMinutes: 30,
    });
  });

  it("parses query strings", () => {
    expect(
      correctionImportQuerySchema.parse({
        dryRun: "true",
        overflow: "manual",
        toleranceMinutes: "10",
      }),
    ).toMatchObject({ dryRun: true, overflow: "manual", toleranceMinutes: 10 });
  });
});
