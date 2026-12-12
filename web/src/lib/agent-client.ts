import { failures, limits, networkEvent, type NetworkEvent } from "./protocol";
import type { UIEvent } from "./types";

function post(path: string, body: object, signal?: AbortSignal): Promise<Response> {
  return fetch("/api/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal
  });
}

export async function resetSession(): Promise<void> {
  const response = await post("session/reset", {});
  if (response.status !== 204) throw new Error("Reset failed");
}

export async function abortRun(requestId: string): Promise<boolean> {
  const response = await post("abort", { requestId }, AbortSignal.timeout(10000));
  if (!response.ok) throw new Error("Cancellation failed");
  return (await response.json()).accepted === true;
}

// Private protocol: one UTF-8 data line per frame, delimited by LF LF.
// Count wire bytes including delimiters before decoding or parsing JSON.
export async function* parseEvents(
  stream: ReadableStream<Uint8Array>, id: string
): AsyncGenerator<NetworkEvent> {

  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const frame = new Uint8Array(limits.frame);
  let length = 0;
  let accepted = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Stream ended without a terminal event.");
      for (const byte of value) {
        if (length >= frame.length) throw new Error("SSE frame exceeds limit.");
        frame[length++] = byte;
        if (byte !== 10 || frame[length - 2] !== 10) continue;
        const line = decoder.decode(frame.subarray(0, length - 2));
        length = 0;
        if (!line.startsWith("data: ")) throw new Error("Invalid SSE frame.");
        const parsed = networkEvent.safeParse(JSON.parse(line.slice(6)));
        if (!parsed.success || parsed.data.runId !== id) throw new Error("Invalid agent event.");
        const event = parsed.data;
        if (accepted === (event.type === "run_accepted")) {
          throw new Error("Unexpected acceptance sequence.");
        }
        accepted = true;
        yield event;
        if (event.type === "run_end") return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function* agentStream(
  prompt: string, requestId: string, signal: AbortSignal,
  onAccepted: () => void
): AsyncGenerator<UIEvent> {
  const response = await post("chat", { prompt, requestId }, signal);
  if (!response.ok) {
    if (response.status === 503) throw new Error(failures.PERSISTENCE_FAILED);
    throw new Error(response.status === 409 ? "Agent is busy." : "Request failed (HTTP " + response.status + ").");
  }
  if (!response.body || response.headers.get("content-type")?.split(";")[0] !== "text/event-stream") {
    await response.body?.cancel();
    throw new Error("Invalid stream response.");
  }
  for await (const event of parseEvents(response.body, requestId)) {
    if (event.type === "run_accepted") {
      onAccepted();
    } else if (event.type === "run_end" && event.errorCode) {
      yield { ...event, error: failures[event.errorCode] };
    } else {
      yield event;
    }
  }
}
