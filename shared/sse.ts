import type { GameState } from "#shared/game-state";
import type { TaskName, TaskPayload, TaskState } from "#shared/tasks";

export interface SseMessage {
  message: string;
}

export interface SseNotification {
  title: string;
  message: string;
}

export interface SseTask {
  id: number;
  name: TaskName;
  state: TaskState;
  payload?: TaskPayload;
  progress?: number;
  message?: string;
  done?: number;
  total?: number;
}

// A field-level change a client can apply to its cached library in place.
export interface SseGamePatch {
  id: number;
  state?: GameState | null;
  hidden?: boolean;
}

// Library changes since the last message: patches apply in place, changedIds
// are games whose rows, playtime or relationships changed and need refetching.
export interface SseGames {
  patches: SseGamePatch[];
  changedIds: number[];
}

// Map of event names to their types
export interface SseMessageMap {
  message: SseMessage;
  notification: SseNotification;
  task: SseTask;
  games: SseGames;
}

export type SseMessageType = keyof SseMessageMap;
