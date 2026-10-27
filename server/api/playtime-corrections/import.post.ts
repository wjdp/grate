import {
  correctionImportQuerySchema,
  correctionsDocumentSchema,
} from "#shared/schemas/playtimeCorrections";
import { importPlaytimeCorrections } from "~~/server/services/playtimeCorrectionImport";
import { respondWithServiceErrors } from "~~/server/utils/respondWithServiceErrors";

export default defineEventHandler(async (event) => {
  const options = await getValidatedQuery(
    event,
    correctionImportQuerySchema.parse,
  );
  const document = await readValidatedBody(
    event,
    correctionsDocumentSchema.parse,
  );
  return respondWithServiceErrors(() =>
    importPlaytimeCorrections(document, options),
  );
});
