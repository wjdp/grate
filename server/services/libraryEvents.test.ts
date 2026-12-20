import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  announceGamePatch,
  announceGamesChanged,
  flushLibraryEvents,
  LIBRARY_EVENT_FLUSH_MS,
} from "~~/server/services/libraryEvents";
import { sseHooks } from "~~/server/sse";

const pushed: unknown[] = [];
const unregister = sseHooks.hook("default", (type, data) => {
  if (type === "games") pushed.push(data);
});

afterAll(unregister);

describe("libraryEvents", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    flushLibraryEvents();
    pushed.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("batches a burst of announcements into one message", () => {
    announceGamePatch({ id: 1, state: "PLAYING" });
    announceGamePatch({ id: 1, hidden: true });
    announceGamesChanged([2, 3]);
    announceGamesChanged([3]);
    expect(pushed).toStrictEqual([]);

    vi.advanceTimersByTime(LIBRARY_EVENT_FLUSH_MS);

    expect(pushed).toStrictEqual([
      {
        patches: [{ id: 1, state: "PLAYING", hidden: true }],
        changedIds: [2, 3],
      },
    ]);
  });

  it("sends nothing when nothing changed", () => {
    announceGamesChanged([]);
    vi.advanceTimersByTime(LIBRARY_EVENT_FLUSH_MS);

    expect(pushed).toStrictEqual([]);
  });

  it("starts a fresh batch after flushing", () => {
    announceGamesChanged([1]);
    vi.advanceTimersByTime(LIBRARY_EVENT_FLUSH_MS);
    announceGamesChanged([2]);
    vi.advanceTimersByTime(LIBRARY_EVENT_FLUSH_MS);

    expect(pushed).toStrictEqual([
      { patches: [], changedIds: [1] },
      { patches: [], changedIds: [2] },
    ]);
  });
});
