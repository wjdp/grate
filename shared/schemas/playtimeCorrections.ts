import { IANAZone } from "luxon";
import { z } from "zod";
import { isValidFuzzyDate } from "../fuzzyDate";
import { gameIdSchema } from "./games";

const fuzzyDateSchema = z
  .string()
  .refine(isValidFuzzyDate, { message: "Not a valid fuzzy date" });

const playtimeCorrectionFields = {
  snapshotId: z.number().int().positive().nullable(),
  minutes: z.number().int().positive(),
  playedFrom: fuzzyDateSchema,
  playedTo: fuzzyDateSchema,
  note: z.string().nullable(),
};

export const createPlaytimeCorrectionBodySchema = z.object({
  provider: z.enum(["steam", "gog", "epic"]),
  providerId: z.number().int().positive(),
  ...playtimeCorrectionFields,
  note: playtimeCorrectionFields.note.optional(),
});

export const patchPlaytimeCorrectionBodySchema = z
  .object(playtimeCorrectionFields)
  .partial();

export const playtimeCorrectionRouterParamsSchema = z.object({
  id: gameIdSchema,
  correctionId: z.coerce.number().int().positive(),
});

export type CreatePlaytimeCorrectionBody = z.infer<
  typeof createPlaytimeCorrectionBodySchema
>;
export type PatchPlaytimeCorrectionBody = z.infer<
  typeof patchPlaytimeCorrectionBodySchema
>;

export const CORRECTIONS_DOCUMENT_SCHEMA = "grate.playtime-corrections/1";

const importedSessionSchema = z.object({
  sourceRef: z.string().min(1),
  playedFrom: fuzzyDateSchema,
  playedTo: fuzzyDateSchema,
  minutes: z.number().int().positive().optional(),
  note: z.string().optional(),
});

export const correctionsDocumentSchema = z.object({
  schema: z.literal(CORRECTIONS_DOCUMENT_SCHEMA),
  generator: z.string().optional(),
  generatedAt: z.string().optional(),
  timezone: z.string().refine((zone) => IANAZone.isValidZone(zone), {
    message: "Not a known IANA timezone",
  }),
  game: z.object({
    provider: z.enum(["steam", "gog", "epic"]),
    providerId: z.coerce.number().int().positive(),
  }),
  sessions: z.array(importedSessionSchema).superRefine((sessions, context) => {
    const seen = new Set<string>();
    for (const [index, { sourceRef }] of sessions.entries()) {
      if (seen.has(sourceRef)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, "sourceRef"],
          message: `Duplicate sourceRef ${sourceRef}`,
        });
      }
      seen.add(sourceRef);
    }
  }),
});

const unaccountedSchema = z.enum(["report", "manual"]).default("report");

export const correctionImportQuerySchema = z.object({
  dryRun: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  overflow: unaccountedSchema,
  unmatched: unaccountedSchema,
  toleranceMinutes: z.coerce.number().int().min(0).default(30),
});

export type CorrectionsDocument = z.infer<typeof correctionsDocumentSchema>;
export type ImportedSession = CorrectionsDocument["sessions"][number];
export type CorrectionImportOptions = z.infer<
  typeof correctionImportQuerySchema
>;
