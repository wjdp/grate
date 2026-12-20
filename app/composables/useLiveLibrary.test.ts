// @vitest-environment nuxt
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import type { SseGames } from "#shared/sse";
import type { GameWithProviders } from "#shared/types/Game";
import {
  emitSseEvent,
  FakeEventSource,
  openSse,
} from "~~/test/fakeEventSource";
import { LIBRARY_REFRESH_DEBOUNCE_MS, useLiveLibrary } from "./useLiveLibrary";

const makeGame = (id: number, name: string): GameWithProviders =>
  ({
    id,
    name,
    state: null,
    hidden: false,
    steamGames: [],
    gogGames: [],
    epicGames: [],
  }) as unknown as GameWithProviders;

let libraryFetches = 0;
let holdLibraryFetch: Promise<void> | undefined;
registerEndpoint("/api/games", async () => {
  libraryFetches++;
  await holdLibraryFetch;
  return { games: [makeGame(1, "Brotato"), makeGame(2, "Blue Prince")] };
});

let recentFetches = 0;
registerEndpoint("/api/test/recent-games", () => {
  recentFetches++;
  return { games: [] };
});

const LiveLibrary = defineComponent({
  async setup() {
    // Before any await: composables lose their effect scope after one.
    useLiveLibrary();
    await Promise.all([
      useFetch("/api/games", { key: "games" }),
      useFetch("/api/test/recent-games", { key: "recent-games" }),
    ]);
    return () => h("div");
  },
});

const cachedGames = () =>
  useNuxtData<{ games: GameWithProviders[] }>("games").data.value?.games;

const emitGames = (message: SseGames) => emitSseEvent("games", message);

const settle = () =>
  new Promise((resolve) =>
    setTimeout(resolve, LIBRARY_REFRESH_DEBOUNCE_MS * 2),
  );

const mounted: { unmount: () => void }[] = [];
const mountLiveLibrary = async () => {
  const component = await mountSuspended(LiveLibrary);
  mounted.push(component);
  return component;
};

beforeEach(() => {
  FakeEventSource.install();
});

afterEach(() => {
  holdLibraryFetch = undefined;
  for (const component of mounted.splice(0)) component.unmount();
});

describe("useLiveLibrary", () => {
  it("patches state and hidden into the cached library without refetching", async () => {
    await mountLiveLibrary();
    const fetchesBefore = libraryFetches;

    emitGames({
      patches: [
        { id: 1, state: "PLAYING" },
        { id: 2, hidden: true },
      ],
      changedIds: [],
    });

    expect(
      cachedGames()?.map(({ state, hidden }) => ({ state, hidden })),
    ).toEqual([
      { state: "PLAYING", hidden: false },
      { state: null, hidden: true },
    ]);
    await settle();
    expect(libraryFetches).toBe(fetchesBefore);
  });

  it("refetches the library once for a burst of changed games", async () => {
    await mountLiveLibrary();
    const fetchesBefore = libraryFetches;

    emitGames({ patches: [], changedIds: [1] });
    emitGames({ patches: [], changedIds: [2] });
    emitGames({ patches: [], changedIds: [1, 2] });
    await settle();

    expect(libraryFetches).toBe(fetchesBefore + 1);
  });

  it("refetches the library after the connection comes back", async () => {
    await mountLiveLibrary();
    openSse();
    const fetchesBefore = libraryFetches;

    openSse();
    await vi.waitFor(() => expect(libraryFetches).toBe(fetchesBefore + 1));
  });

  it("refetches views that depend on a patched field", async () => {
    await mountLiveLibrary();
    const libraryFetchesBefore = libraryFetches;
    const recentFetchesBefore = recentFetches;

    emitGames({ patches: [{ id: 1, state: "PLAYING" }], changedIds: [] });
    await settle();

    expect(recentFetches).toBe(recentFetchesBefore + 1);
    expect(libraryFetches).toBe(libraryFetchesBefore);
  });

  it("keeps a patch that arrives while the library is being refetched", async () => {
    await mountLiveLibrary();
    let release = () => {};
    holdLibraryFetch = new Promise((resolve) => {
      release = resolve;
    });
    const fetchesBefore = libraryFetches;

    emitGames({ patches: [], changedIds: [2] });
    await vi.waitFor(() => expect(libraryFetches).toBe(fetchesBefore + 1));
    emitGames({ patches: [{ id: 1, state: "PLAYING" }], changedIds: [] });
    release();
    await settle();

    expect(cachedGames()?.find((game) => game.id === 1)?.state).toBe("PLAYING");
  });
});
