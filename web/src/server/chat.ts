import { z } from "zod";
import type { AgentHarness } from "../../../dist/web-api.js";
import { limits, requestId } from "../lib/protocol";
import { adaptAgentEvent } from "./event-adapter";
import { readBody } from "./request-body";
import type { RunManager } from "./run-manager";
import { eventStream } from "./sse-writer";

const chatBody = z.object({
  requestId,
  prompt: z.string().refine(value =>
    Boolean(value.trim()) && Buffer.byteLength(value) <= limits.prompt)
}).strict();

type Harness = Pick<AgentHarness,
  "run" | "subscribe" | "abort" | "dispose" | "lastRunOutcome" | "sessionId">;

export async function chat<H extends Harness>(
  request: Request, manager: RunManager<H>
): Promise<Response> {
  const body = await readBody(request, limits.chat, chatBody);
  if (body instanceof Response) return body;
  const { requestId: runId, prompt } = body;
  const run = manager.reserve(runId);
  if (run === "busy") return new Response(null, { status: 409 });
  if (run === "faulted") return new Response(null, { status: 503 });

  const stream = eventStream(request.signal, () => manager.disconnect(run), async send => {
    let unsubscribe: (() => void) | undefined;
    const terminal = { type: "run_end", runId } as const;
    try {
      if (run.cancelled) return;
      send({ type: "run_accepted", runId });
      let harness: H;
      try {
        harness = await manager.prepare(run);
      } catch {
        return send({ ...terminal, status: "failed", errorCode: "INITIALIZATION_FAILED" });
      }
      if (run.cancelled) return send({ ...terminal, status: "aborted" });

      let backendId: string | undefined;
      unsubscribe = harness.subscribe(event => {
        if (event.sessionId !== harness.sessionId) return;
        if (event.type === "agent_start") backendId ??= event.runId;
        if (!backendId || backendId !== event.runId) return;
        const data = adaptAgentEvent(event, runId);
        if (data) send(data);
      });
      try {
        await harness.run(prompt);
        send({ ...terminal, status: "completed" });
      } catch {
        switch (harness.lastRunOutcome) {
          case "persistence_failed":
            manager.markFaulted(run);
            return send({ ...terminal, status: "failed", errorCode: "PERSISTENCE_FAILED" });
          case "aborted":
            return send({ ...terminal, status: "aborted" });
          default:
            return send({ ...terminal, status: "failed", errorCode: "EXECUTION_FAILED" });
        }
      }
    } finally {
      try {
        unsubscribe?.();
      } finally {
        manager.release(run);
      }
    }
  });

  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no"
  } });
}
