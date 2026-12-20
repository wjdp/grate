import type { SseGamePatch } from "#shared/sse";
import { useSseEvent } from "~~/server/sse";

// A sync can touch hundreds of games in a burst; batching sends one message.
export const LIBRARY_EVENT_FLUSH_MS = 100;

const patches = new Map<number, SseGamePatch>();
const changedIds = new Set<number>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleFlush() {
  flushTimer ??= setTimeout(flushLibraryEvents, LIBRARY_EVENT_FLUSH_MS);
}

export function announceGamePatch(patch: SseGamePatch) {
  patches.set(patch.id, { ...patches.get(patch.id), ...patch });
  scheduleFlush();
}

export function announceGamesChanged(ids: Iterable<number>) {
  for (const id of ids) changedIds.add(id);
  if (changedIds.size > 0) scheduleFlush();
}

export function flushLibraryEvents() {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  if (patches.size === 0 && changedIds.size === 0) return;
  useSseEvent().push("games", {
    patches: [...patches.values()],
    changedIds: [...changedIds],
  });
  patches.clear();
  changedIds.clear();
}
