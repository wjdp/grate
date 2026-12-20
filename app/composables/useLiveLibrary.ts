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

// Keeps this tab's cached library in step with changes made in other tabs, on
// other devices and by the server's own syncs. Mount once, in the layout.
export function useLiveLibrary() {
  const { onMessage, onReconnect } = useSseClient();
  const { data: library } = useNuxtData<{ games: GameWithProviders[] }>(
    "games",
  );
  const { data: duplicateCountData } = useNuxtData<number>("duplicate-count");
  const duplicateCount = useDuplicateCount();

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      refreshTimer = undefined;
      await refreshNuxtData(LIBRARY_DATA_KEYS);
      if (duplicateCountData.value != null) {
        duplicateCount.value = duplicateCountData.value;
      }
    }, LIBRARY_REFRESH_DEBOUNCE_MS);
  };
  onScopeDispose(() => clearTimeout(refreshTimer));

  onMessage("games", ({ patches, changedIds }) => {
    if (patches.length > 0 && library.value) {
      const games = applyGamePatches(library.value.games, patches);
      if (games !== library.value.games) {
        library.value = { ...library.value, games };
      }
    }
    if (changedIds.length > 0) scheduleRefresh();
  });

  onReconnect(scheduleRefresh);
}
