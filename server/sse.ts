import { appendResponseHeader, createEventStream, type H3Event } from "h3";
import { createHooks } from "hookable";
import type { SseMessageMap, SseMessageType } from "#shared/sse";

const defaultBusName = "default";

export interface ServerSentEvent {
  [key: string]: <T extends SseMessageType>(
    type: T,
    data: SseMessageMap[T],
  ) => void;
}

export const sseHooks = createHooks<ServerSentEvent>();

export const useSse = (event: H3Event, busName: string = defaultBusName) => {
  const eventStream = createEventStream(event);
  let counter = 0;

  // Used by Nginx to disable response buffering
  appendResponseHeader(event, "X-Accel-Buffering", "no");

  const unregister = sseHooks.hook(
    busName,
    <T extends SseMessageType>(type: T, data: SseMessageMap[T]) => {
      console.log("got", type, data, "on", busName);
      eventStream.push({
        id: (counter++).toString(),
        event: type,
        retry: 2,
        data: JSON.stringify(data),
      });
    },
  );

  eventStream.onClosed(unregister);

  const { push } = useSseEvent(busName);

  return {
    eventStream,
    push,
    close: (callback: () => void) => eventStream.onClosed(callback),
  };
};

export const useSseEvent = (busName: string = defaultBusName) => {
  return {
    push: <T extends SseMessageType>(name: T, data: SseMessageMap[T]) => {
      console.log("pushing", name, data, "on", busName);
      sseHooks.callHook(busName, name, data);
    },
  };
};
