import { onTestFinished } from "vitest";
import type { SseGames } from "#shared/sse";
import { flushLibraryEvents } from "~~/server/services/libraryEvents";
import { sseHooks } from "~~/server/sse";

// Collects the library messages pushed during one test. Call before acting;
// flush() sends any batch still waiting on its timer and returns everything.
export function captureLibraryEvents() {
  flushLibraryEvents();
  const events: SseGames[] = [];
  const unregister = sseHooks.hook("default", (type, data) => {
    if (type === "games") events.push(data as SseGames);
  });
  onTestFinished(unregister);
  const flush = () => {
    flushLibraryEvents();
    return events;
  };
  return {
    flush,
    changedIds: () => flush().flatMap((event) => event.changedIds),
    patches: () => flush().flatMap((event) => event.patches),
  };
}
