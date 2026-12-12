import { limits, type NetworkEvent } from "../lib/protocol";

export function eventStream(
  signal: AbortSignal,
  disconnect: () => void,
  execute: (send: (event: NetworkEvent) => void) => Promise<void>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = () => {
        if (closed) return;
        closed = true;
        controller.error(new Error("Stream interrupted"));
        disconnect();
      };
      const send = (event: NetworkEvent) => {
        if (closed) return;
        try {
          const chunk = encoder.encode("data: " + JSON.stringify(event) + "\n\n");
          if (chunk.byteLength > limits.frame ||
              chunk.byteLength > (controller.desiredSize ?? 0)) {
            return fail();
          }
          controller.enqueue(chunk);
        } catch {
          fail();
        }
      };
      signal.addEventListener("abort", fail, { once: true });
      if (signal.aborted) fail();
      void execute(send).catch(fail).finally(() => {
        signal.removeEventListener("abort", fail);
        if (!closed) {
          closed = true;
          controller.close();
        }
      });
    },
    cancel() {
      if (!closed) {
        closed = true;
        disconnect();
      }
    }
  }, new ByteLengthQueuingStrategy({ highWaterMark: limits.queue }));
}
