import type { UIEvent } from "./types";

function abortError(signal: AbortSignal): unknown {
  return signal.reason ??
    new DOMException("The run was aborted", "AbortError");
}

function sleep(
  ms: number,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }

    function onAbort() {
      clearTimeout(timer);
      reject(abortError(signal));
    }

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal.addEventListener("abort", onAbort, {
      once: true
    });
  });
}

/**
 * Deterministic mock stream for Day 18.
 *
 * It deliberately yields no `run_start`: the page dispatches that event
 * locally before consuming the stream so a request that fails before its
 * first event still has a visible Run lifecycle.
 */
export async function* mockAgentStream(
  runId: string,
  signal: AbortSignal
): AsyncGenerator<UIEvent, void, void> {
  signal.throwIfAborted();

  const steps: Array<{
    delayMs: number;
    event: UIEvent;
  }> = [
    {
      delayMs: 180,
      event: {
        type: "text_delta",
        runId,
        text: "I will inspect the runtime before changing it."
      }
    },
    {
      delayMs: 220,
      event: {
        type: "tool_start",
        runId,
        toolCallId: "call-read-agent",
        name: "read_file",
        arguments: {
          path: "src/agent/agent.ts"
        }
      }
    },
    {
      delayMs: 260,
      event: {
        type: "tool_end",
        runId,
        toolCallId: "call-read-agent",
        result:
          "Read 124 lines from src/agent/agent.ts."
      }
    },
    {
      delayMs: 180,
      event: {
        type: "text_delta",
        runId,
        text:
          "The abort path is clear. I will update the event mapping next."
      }
    },
    {
      delayMs: 220,
      event: {
        type: "tool_start",
        runId,
        toolCallId: "call-edit-events",
        name: "edit_file",
        arguments: {
          path: "src/agent/events.ts",
          change: "map tool_end.content to the UI result field"
        }
      }
    },
    {
      delayMs: 260,
      event: {
        type: "tool_end",
        runId,
        toolCallId: "call-edit-events",
        result: "Updated 2 lines in src/agent/events.ts."
      }
    },
    {
      delayMs: 200,
      event: {
        type: "text_delta",
        runId,
        text:
          "Done. The mock stream preserves the order of text and tool events."
      }
    },
    {
      delayMs: 80,
      event: {
        type: "run_end",
        runId,
        status: "completed"
      }
    }
  ];

  for (const step of steps) {
    await sleep(step.delayMs, signal);
    yield step.event;
  }
}
