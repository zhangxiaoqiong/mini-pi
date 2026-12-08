
import type {
  Message,
  AssistantMessage,
  ToolCall
} from "./types.js";

import type {
  ToolDefinition
} from "../tools/types.js";

export type ModelStreamEvent =
  | {
      type: "text_delta";
      text: string;
    }
  | {
      type: "tool_call";
      call: ToolCall;
    };

export interface ModelProvider {
  readonly model: string;

  complete(
    messages: Message[],
    tools?: ToolDefinition[],
    signal?: AbortSignal
  ): Promise<AssistantMessage>;

  stream(
    messages: Message[],
    tools?: ToolDefinition[],
    signal?: AbortSignal
  ): AsyncIterable<ModelStreamEvent>;
}
