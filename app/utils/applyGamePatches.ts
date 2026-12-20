import type { SseGamePatch } from "#shared/sse";

// Returns the same array when no patch touches it, so unrelated messages do
// not re-render the library.
export default function applyGamePatches<
  T extends { id: number; state: SseGamePatch["state"]; hidden: boolean },
>(games: T[], patches: SseGamePatch[]): T[] {
  const byId = new Map(patches.map((patch) => [patch.id, patch]));
  let changed = false;
  const patched = games.map((game) => {
    const patch = byId.get(game.id);
    if (!patch) return game;
    const { id: _id, ...fields } = patch;
    const next = { ...game, ...fields };
    if (next.state === game.state && next.hidden === game.hidden) return game;
    changed = true;
    return next;
  });
  return changed ? patched : games;
}
