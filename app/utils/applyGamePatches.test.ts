import { describe, expect, it } from "vitest";
import applyGamePatches from "./applyGamePatches";

const games = [
  { id: 1, name: "Brotato", state: null, hidden: false },
  { id: 2, name: "Blue Prince", state: "BACKLOG" as const, hidden: false },
];

describe("applyGamePatches", () => {
  it("applies only the fields each patch carries", () => {
    const patched = applyGamePatches(games, [
      { id: 1, state: "PLAYING" },
      { id: 2, hidden: true },
    ]);

    expect(patched).toStrictEqual([
      { id: 1, name: "Brotato", state: "PLAYING", hidden: false },
      { id: 2, name: "Blue Prince", state: "BACKLOG", hidden: true },
    ]);
  });

  it("returns the same array when nothing changes", () => {
    expect(applyGamePatches(games, [{ id: 1, state: null }])).toBe(games);
    expect(applyGamePatches(games, [{ id: 99, state: "PLAYING" }])).toBe(games);
  });
});
