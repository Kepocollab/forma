import { afterEach, describe, expect, it, vi } from "vitest";
import { readSseStream, SseIdleTimeout } from "./sse";

function feed() {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start: controller => { stream = controller; }, cancel,
  });
  const put = (text: string) => stream.enqueue(new TextEncoder().encode(text));
  const close = () => stream.close();
  return { body, put, close, cancel };
}

afterEach(() => vi.useRealTimers());

describe("SSE idle and completion", () => {
  it("cancels a silent stream even when the server keeps the socket alive", async () => {
    vi.useFakeTimers();
    const f = feed();
    const onFrame = vi.fn();
    const done = expect(readSseStream(f.body, onFrame, undefined, 60)).rejects.toBeInstanceOf(SseIdleTimeout);
    await vi.advanceTimersByTimeAsync(30);
    f.put(": keep-alive\n\n");
    await vi.advanceTimersByTimeAsync(30);
    await done;
    expect(f.cancel).toHaveBeenCalledOnce();
    expect(onFrame).not.toHaveBeenCalled();
    expect(f.body.locked).toBe(false);
  });

  it("allows a real data frame to renew the budget and an explicit end to close the reader", async () => {
    vi.useFakeTimers();
    const f = feed();
    const received: string[] = [];
    const done = readSseStream(f.body, frame => {
      if (frame.data === "[DONE]") return false;
      received.push(frame.data);
    }, undefined, 60);
    await vi.advanceTimersByTimeAsync(42);
    f.put("data: live\n\n");
    await vi.advanceTimersByTimeAsync(42);
    f.put("data: [DONE]\n\ndata: too late\n\n");
    await vi.advanceTimersByTimeAsync(150);
    await done;
    expect(received).toEqual(["live"]);
    expect(f.cancel).toHaveBeenCalledOnce();
    expect(f.body.locked).toBe(false);
  });

  it("drains cleanly to EOF on [DONE] without brutal reader.cancel() when server closes normally", async () => {
    const f = feed();
    const received: string[] = [];
    const done = readSseStream(f.body, frame => {
      if (frame.data === "[DONE]") return false;
      received.push(frame.data);
    });
    f.put("data: live\n\ndata: [DONE]\n\n");
    f.close();
    await done;
    expect(received).toEqual(["live"]);
    expect(f.cancel).not.toHaveBeenCalled();
    expect(f.body.locked).toBe(false);
  });

  it("keeps a user cancellation distinct from a timeout", async () => {
    const f = feed();
    const run = new AbortController();
    const done = expect(readSseStream(f.body, () => undefined, run.signal)).rejects.toMatchObject({ name: "AbortError" });
    run.abort();
    await done;
    expect(f.body.locked).toBe(false);
  });
});
