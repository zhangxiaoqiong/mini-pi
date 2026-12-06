
// Tool invocation requested by a model.
export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

// System instructions.
export interface SystemMessage {
  role: "system";
  content: string;
}

// User input.
export interface UserMessage {
  role: "user";
  content: string;
}

// Model response.
export interface AssistantMessage {
  role: "assistant";
  content: string;
  toolCalls?: ToolCall[];
}

// Tool execution result.
export interface ToolMessage {
  role: "tool";
  toolCallId: string;
  content: string;
  isError?: boolean;
}

// Unified internal message protocol.
export type Message =
  | SystemMessage
  | UserMessage
  | AssistantMessage
  | ToolMessage;
