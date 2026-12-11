/**
 * Client-side UI contracts for the Mini Pi web console.
 *
 * These types intentionally do not import backend AgentEvent types. The UI
 * consumes a small, stable projection of runtime events; Day 19 will add an
 * adapter between the backend event stream and this UI protocol.
 */

export type RunStatus =
  | "idle"
  | "running"
  | "completed"
  | "failed"
  | "aborted";

export type ToolStatus =
  | "running"
  | "success"
  | "error"
  | "cancelled";

export interface ToolExecution {
  /** Unique across runs: `${runId}:${toolCallId}`. */
  id: string;
  runId: string;
  toolCallId: string;
  name: string;
  arguments: unknown;
  status: ToolStatus;
  result?: string;
}

export type MessagePart =
  | {
      type: "text";
      /** Deterministic part ID; the reducer must stay free of side effects. */
      id: string;
      content: string;
    }
  | {
      type: "tool";
      /** Deterministic part ID; references an entry in ChatState.tools. */
      id: string;
      toolCallId: string;
    };

export interface ChatMessage {
  id: string;
  runId: string;
  role: "user" | "assistant";
  parts: MessagePart[];
}

export interface ChatState {
  messages: ChatMessage[];
  tools: ToolExecution[];
  status: RunStatus;
  /**
   * Client-side request correlation ID. In Day 19 the API adapter maps this
   * to the backend Agent run ID instead of assuming they are the same value.
   */
  runId: string | null;
  error: string | null;
}

export type UIEvent =
  | {
      type: "run_start";
      runId: string;
      prompt: string;
    }
  | {
      type: "text_delta";
      runId: string;
      text: string;
    }
  | {
      type: "tool_start";
      runId: string;
      toolCallId: string;
      name: string;
      arguments: unknown;
    }
  | {
      type: "tool_end";
      runId: string;
      toolCallId: string;
      result: string;
      isError?: boolean;
    }
  | {
      type: "run_end";
      runId: string;
      status: Exclude<RunStatus, "idle" | "running">;
      error?: string;
    };
