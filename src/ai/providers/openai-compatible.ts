
import type {
  ModelProvider,
  ModelStreamEvent
} from "../provider.js";

import type {
  Message,
  AssistantMessage,
  ToolCall
} from "../types.js";

import type {
  ToolDefinition
} from "../../tools/types.js";

import {
  ToolCallAssembler,
  type ToolCallDelta
} from "../tool-call-assembler.js";

import { parseSSE } from "../sse.js";

export interface ProviderConfig {
  baseURL: string;
  apiKey: string;
  model: string;
}

interface StreamChunk {
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: ToolCallDelta[];
    };
    finish_reason?: string | null;
  }[];
  error?: {
    message?: string;
  };
}

export class OpenAICompatibleProvider
  implements ModelProvider {

  readonly model: string;

  constructor(
    private readonly config: ProviderConfig
  ) {
    const url = new URL(config.baseURL);

    if (
      url.protocol !== "https:" &&
      url.protocol !== "http:"
    ) {
      throw new Error("Unsupported URL protocol");
    }

    this.model = config.model;
  }

  private formatMessages(messages: Message[]) {
    return messages.map(message => {
      if (message.role === "tool") {
        return {
          role: "tool",
          tool_call_id: message.toolCallId,
          content: message.content
        };
      }

      if (
        message.role === "assistant" &&
        message.toolCalls?.length
      ) {
        return {
          role: "assistant",
          content: message.content || null,

          tool_calls: message.toolCalls.map(call => ({
            id: call.id,
            type: "function",
            function: {
              name: call.name,
              arguments: JSON.stringify(
                call.arguments
              )
            }
          }))
        };
      }

      return {
        role: message.role,
        content: message.content
      };
    });
  }

  async *stream(
    messages: Message[],
    tools: ToolDefinition[] = [],
    signal?: AbortSignal
  ): AsyncGenerator<ModelStreamEvent> {

    const url =
      this.config.baseURL.replace(/\/+$/, "") +
      "/chat/completions";

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
        Accept: "text/event-stream"
      },

      body: JSON.stringify({
        model: this.model,
        messages: this.formatMessages(messages),
        stream: true,

        ...(tools.length > 0 ? {
          tools: tools.map(tool => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters
            }
          }))
        } : {})
      }),

      signal: signal ?? AbortSignal.timeout(120000)
    });

    if (!response.ok) {
      throw new Error(
        `Model API error: HTTP ${response.status}`
      );
    }

    if (!response.body) {
      throw new Error("Missing response body");
    }

    if (
      !response.headers.get("content-type")
        ?.includes("text/event-stream")
    ) {
      await response.body.cancel();
      throw new Error("Expected an SSE response");
    }

    const assembler = new ToolCallAssembler();

    let finished = false;
    let finishReason: string | undefined;

    for await (const data of parseSSE(response.body)) {
      signal?.throwIfAborted();
      
      if (data === "[DONE]") {
        finished = true;
        break;
      }

      const chunk = JSON.parse(data) as StreamChunk;

      if (chunk.error) {
        throw new Error(
          chunk.error.message ?? "Model stream error"
        );
      }

      const choice = chunk.choices?.[0];
      const delta = choice?.delta;

      if (
        typeof delta?.content === "string" &&
        delta.content
      ) {
        yield {
          type: "text_delta",
          text: delta.content
        };
      }

      for (const call of delta?.tool_calls ?? []) {
        assembler.add(call);
      }

      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
        finished = true;
      }
    }

    if (!finished) {
      throw new Error("Model stream ended unexpectedly");
    }

    if (
      finishReason === "length" ||
      finishReason === "content_filter"
    ) {
      throw new Error(
        `Incomplete response: ${finishReason}`
      );
    }

    const calls = assembler.build();

    if (calls.length && finishReason !== "tool_calls") {
      throw new Error("Unexpected tool call termination");
    }

    if (!calls.length && finishReason === "tool_calls") {
      throw new Error("Missing tool calls");
    }

    for (const call of calls) {
      yield {
        type: "tool_call",
        call
      };
    }
  }

  async complete(
    messages: Message[],
    tools: ToolDefinition[] = [],
    signal?: AbortSignal
  ): Promise<AssistantMessage> {

    let content = "";
    const toolCalls: ToolCall[] = [];

    for await (
      const event of this.stream(messages, tools, signal)
    ) {
      if (event.type === "text_delta") {
        content += event.text;
      }

      if (event.type === "tool_call") {
        toolCalls.push(event.call);
      }
    }

    return {
      role: "assistant",
      content,
      ...(toolCalls.length ? { toolCalls } : {})
    };
  }
}
