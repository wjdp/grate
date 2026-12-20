import type { SseGamePatch } from "#shared/sse";

interface LiveGameHandlers {
  applyPatch: (patch: SseGamePatch) => void;
  refresh: () => unknown;
}

// Keeps a game page in step with changes made elsewhere. A page that is
// being navigated away from, such as after merging its game into another,
// ignores messages so its refetch cannot 404 over the page replacing it.
export function useLiveGame(id: number, handlers: LiveGameHandlers) {
  const pageRoute = useRoute();
  const { currentRoute } = useRouter();
  const isCurrentPage = () => currentRoute.value.path === pageRoute.path;

  const { onMessage, onReconnect } = useSseClient();

  onMessage("games", ({ patches, changedIds }) => {
    if (!isCurrentPage()) return;
    if (changedIds.includes(id)) {
      handlers.refresh();
      return;
    }
    for (const patch of patches) {
      if (patch.id === id) handlers.applyPatch(patch);
    }
  });

  onReconnect(() => {
    if (isCurrentPage()) handlers.refresh();
  });

  return { isCurrentPage };
}
