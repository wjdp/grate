import { beforeAll } from "vitest";

// Each test file gets its own module graph, hence its own :memory: database.
// The Nuxt environment resets modules after setup files load, so import the
// client lazily to migrate the same instance the test file imports.
beforeAll(async () => {
  const { db, sqlite } = await import("~~/server/database/client");
  const { runMigrations } = await import("~~/server/database/migrate");
  runMigrations(sqlite, db);
});
