// @vitest-environment nuxt
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, provide } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { PageRouteSymbol } from "#app/components/injections";
import type { SseGames } from "#shared/sse";
import {
  emitSseEvent,
  FakeEventSource,
  openSse,
} from "~~/test/fakeEventSource";
import { useLiveGame } from "./useLiveGame";

const GAME_ID = 1;

const applyPatch = vi.fn();
const refresh = vi.fn();

const LiveGame = defineComponent({
  setup() {
    useLiveGame(GAME_ID, { applyPatch, refresh });
    return () => h("div");
  },
});

// Stands in for <NuxtPage>, which gives each page the route it was rendered
// for rather than the router's current one.
const GamePage = defineComponent({
  setup() {
    provide(
      PageRouteSymbol,
      useRouter().resolve(
        `/game/${GAME_ID}`,
      ) as unknown as RouteLocationNormalizedLoaded,
    );
    return () => h(LiveGame);
  },
});

const emitGames = (message: SseGames) => emitSseEvent("games", message);

const mounted: { unmount: () => void }[] = [];
const mountGamePage = async () => {
  const component = await mountSuspended(GamePage, {
    route: `/game/${GAME_ID}`,
  });
  mounted.push(component);
  return component;
};

beforeEach(() => {
  FakeEventSource.install();
  applyPatch.mockReset();
  refresh.mockReset();
});

afterEach(() => {
  for (const component of mounted.splice(0)) component.unmount();
});

describe("useLiveGame", () => {
  it("applies a patch for this game without refetching", async () => {
    await mountGamePage();

    emitGames({ patches: [{ id: GAME_ID, state: "PLAYING" }], changedIds: [] });

    expect(applyPatch).toHaveBeenCalledWith({ id: GAME_ID, state: "PLAYING" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refetches when this game changes", async () => {
    await mountGamePage();

    emitGames({ patches: [], changedIds: [2, GAME_ID] });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("ignores other games", async () => {
    await mountGamePage();

    emitGames({ patches: [{ id: 2, hidden: true }], changedIds: [2] });

    expect(applyPatch).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores messages once navigation has left the page", async () => {
    await mountGamePage();
    await useRouter().push("/game/2");

    emitGames({ patches: [], changedIds: [GAME_ID] });
    openSse();
    openSse();

    expect(refresh).not.toHaveBeenCalled();
  });
});
