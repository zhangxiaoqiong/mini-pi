import type { UIEvent } from "./types";

export type RunStream = (
  runId: string,
  signal: AbortSignal
) => AsyncIterable<UIEvent>;

export interface RunSessionOptions {
  runId: string;
  prompt: string;
  signal: AbortSignal;
  stream: RunStream;
  dispatch: (event: UIEvent) => void;
}

function formatError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error);
}

/**
 * Owns the Run lifecycle contract for the UI.
 *
 * `run_start` is dispatched before the stream function is invoked. A real API
 * can fail before producing its first event; the Run must still exist so the
 * catch path can surface a terminal `failed` state.
 */
export async function runSession({
  runId,
  prompt,
  signal,
  stream,
  dispatch
}: RunSessionOptions): Promise<void> {
  dispatch({
    type: "run_start",
    runId,
    prompt
  });

  let sawTerminalEvent = false;

  try {
    for await (const event of stream(runId, signal)) {
      if (event.type === "run_end") {
        sawTerminalEvent = true;
      }

      dispatch(event);
    }

    if (!sawTerminalEvent) {
      dispatch({
        type: "run_end",
        runId,
        status: signal.aborted ? "aborted" : "failed",
        error: signal.aborted
          ? undefined
          : "The stream ended without a terminal event."
      });
    }
  } catch (error) {
    dispatch({
      type: "run_end",
      runId,
      status: signal.aborted ? "aborted" : "failed",
      error: signal.aborted
        ? undefined
        : formatError(error)
    });
  }
}
