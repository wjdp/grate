import type { SseGamePatch } from "#shared/sse";
import type { GameWithProviders } from "#shared/types/Game";

// Long enough to fold a sync's or a sorting session's burst of messages into
// one refetch, short enough to feel live.
export const LIBRARY_REFRESH_DEBOUNCE_MS = 300;

// Data derived from the whole library, refetched when games change elsewhere.
export const LIBRARY_DATA_KEYS = [
  "games",
  "recent-games",
  "duplicate-count",
  "duplicates",
  "activity",
];

// The library cache is patched in place, but other views filter or render on
// these fields and are cheaper to refetch than to patch.
const STATE_DEPENDENT_KEYS = ["recent-games"];
const HIDDEN_DEPENDENT_KEYS = ["recent-games", "duplicate-count", "duplicates"];

function keysAffectedBy(patches: SseGamePatch[]) {
  const keys = new Set<string>();
  for (const patch of patches) {
    if ("state" in patch) for (const key of STATE_DEPENDENT_KEYS) keys.add(key);
    if ("hidden" in patch) {
      for (const key of HIDDEN_DEPENDENT_KEYS) keys.add(key);
    }
  }
  return keys;
}

// Keeps this tab's cached library in step with changes made in other tabs, on
// other devices and by the server's own syncs. Mount once, in the layout.
export function useLiveLibrary() {
  const { onMessage, onReconnect } = useSseClient();
  const { data: library } = useNuxtData<{ games: GameWithProviders[] }>(
    "games",
  );
  const { data: duplicateCountData } = useNuxtData<number>("duplicate-count");
  const duplicateCount = useDuplicateCount();

  const applyPatches = (patches: SseGamePatch[]) => {
    if (!library.value) return;
    const games = applyGamePatches(library.value.games, patches);
    if (games !== library.value.games) {
      library.value = { ...library.value, games };
    }
  };

  // A library refetch that started before a patch can land after it and
  // carry the old values, so patches seen meanwhile are applied again.
  let libraryRefreshesInFlight = 0;
  const patchesDuringRefresh: SseGamePatch[] = [];

  const pendingKeys = new Set<string>();
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  const refreshPending = async () => {
    refreshTimer = undefined;
    const keys = [...pendingKeys];
    pendingKeys.clear();
    const refreshesLibrary = keys.includes("games");
    if (refreshesLibrary) libraryRefreshesInFlight++;
    try {
      await refreshNuxtData(keys);
    } finally {
      if (refreshesLibrary) libraryRefreshesInFlight--;
    }
    if (refreshesLibrary) {
      applyPatches(patchesDuringRefresh);
      if (libraryRefreshesInFlight === 0) patchesDuringRefresh.length = 0;
    }
    if (duplicateCountData.value != null) {
      duplicateCount.value = duplicateCountData.value;
    }
  };

  const scheduleRefresh = (keys: Iterable<string>) => {
    for (const key of keys) pendingKeys.add(key);
    if (pendingKeys.size === 0) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshPending, LIBRARY_REFRESH_DEBOUNCE_MS);
  };
  onScopeDispose(() => clearTimeout(refreshTimer));

  onMessage("games", ({ patches, changedIds }) => {
    if (patches.length > 0) {
      applyPatches(patches);
      if (libraryRefreshesInFlight > 0) patchesDuringRefresh.push(...patches);
    }
    scheduleRefresh(
      changedIds.length > 0 ? LIBRARY_DATA_KEYS : keysAffectedBy(patches),
    );
  });

  onReconnect(() => scheduleRefresh(LIBRARY_DATA_KEYS));
}
