import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SteamGame } from "~~/server/database/schema";
import {
  findGamesNeedingStoreData,
  populateStoreData,
} from "~~/server/providers/steam/service";
import type { Task } from "~~/server/tasks/queue";
import populateStoreDataTask from "./populateStoreData";

vi.mock("#shared/utils/sleep", () => ({ default: vi.fn() }));
vi.mock("~~/server/tasks/queue", () => ({ updateInProgressTask: vi.fn() }));
vi.mock("~~/server/providers/steam/service", () => ({
  findGamesNeedingStoreData: vi.fn(),
  populateStoreData: vi.fn(),
}));

const task: Task = { id: 1, name: "populateStoreData", state: "in_progress" };

const game = (appId: number, name: string) => ({ appId, name }) as SteamGame;

describe("populateStoreData task", () => {
  beforeEach(() => {
    vi.mocked(populateStoreData).mockReset();
    vi.mocked(findGamesNeedingStoreData).mockResolvedValue([
      game(1836200, "Fallout 76 Public Test Server"),
      game(1931770, "Chants of Sennaar"),
      game(5458210, "How They Built the Pyramids"),
    ]);
  });

  it("keeps going past a game that fails and reports it at the end", async () => {
    vi.mocked(populateStoreData).mockImplementation(async (appId) => {
      if (appId === 1836200) throw new Error("developers missing");
      return game(appId, "fetched");
    });

    await expect(populateStoreDataTask(task)).rejects.toThrow(
      "Store data failed for 1 of 3 games: Fallout 76 Public Test Server (1836200)",
    );
    expect(vi.mocked(populateStoreData).mock.calls).toStrictEqual([
      [1836200],
      [1931770],
      [5458210],
    ]);
  });

  it("succeeds when every game is populated", async () => {
    vi.mocked(populateStoreData).mockImplementation(async (appId) =>
      game(appId, "fetched"),
    );

    await expect(populateStoreDataTask(task)).resolves.toBeUndefined();
    expect(populateStoreData).toHaveBeenCalledTimes(3);
  });
});
