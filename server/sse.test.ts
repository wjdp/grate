import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createEvent } from "h3";
import { describe, expect, it, vi } from "vitest";
import { useSse, useSseEvent } from "./sse";

function makeEvent() {
  const request = new IncomingMessage(new Socket());
  return createEvent(request, new ServerResponse(request));
}

describe("useSse", () => {
  it("forwards bus messages to an open stream", () => {
    const { eventStream } = useSse(makeEvent(), "open-bus");
    const forwarded = vi.spyOn(eventStream, "push");

    useSseEvent("open-bus").push("message", { message: "hello" });

    expect(forwarded).toHaveBeenCalledTimes(1);
  });

  it("stops forwarding bus messages once its stream closes", async () => {
    const { eventStream } = useSse(makeEvent(), "closing-bus");
    const forwarded = vi.spyOn(eventStream, "push");

    await eventStream.close();
    await new Promise((resolve) => setImmediate(resolve));
    useSseEvent("closing-bus").push("message", { message: "after close" });

    expect(forwarded).not.toHaveBeenCalled();
  });
});
