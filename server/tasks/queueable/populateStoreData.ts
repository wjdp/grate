import sleep from "#shared/utils/sleep";
import {
  findGamesNeedingStoreData,
  populateStoreData,
} from "~~/server/providers/steam/service";
import type { Task } from "~~/server/tasks/queue";
import { updateInProgressTask } from "~~/server/tasks/queue";

const STORE_REQUEST_INTERVAL_MS = 1500;

// One app the store API answers oddly must not hold back every app after it,
// so failures are collected and reported once the rest have been tried.
export default async (task: Task) => {
  const games = await findGamesNeedingStoreData();
  const total = games.length;
  const failures: string[] = [];
  for (const [index, game] of games.entries()) {
    console.log(`Populating store data for game ${game.appId}`);
    try {
      await populateStoreData(game.appId);
    } catch (error) {
      console.error(
        `Store data failed for ${game.name} (${game.appId})`,
        error,
      );
      failures.push(`${game.name} (${game.appId})`);
    }
    const done = index + 1;
    await updateInProgressTask(task, {
      progress: done / total,
      done,
      total,
      message: `Populated store data for ${game.name}`,
    });
    await sleep(STORE_REQUEST_INTERVAL_MS);
  }
  if (failures.length > 0) {
    throw new Error(
      `Store data failed for ${failures.length} of ${total} games: ${failures.join(", ")}`,
    );
  }
};
