
import type { ModelProvider } from "../provider.js";

import type {
  Message,
  AssistantMessage
} from "../types.js";

import { parseSSE } from "../sse.js";

export interface ProviderConfig {
  baseURL: string;
  apiKey: string;
  model: string;
}

interface CompletionResponse {
  choices: {
    message: {
      content: string | null;
    };
  }[];
}

interface StreamChunk {
  choices?: {
    delta?: {
      content?: string | null;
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
      throw new Error(
        `Unsupported protocol: ${url.protocol}`
      );
    }

    this.model = config.model;
  }

  private async request(
    messages: Message[],
    stream: boolean
  ): Promise<Response> {

    const apiMessages = messages.map(message => {
      if (
        message.role === "tool" ||
        (
          message.role === "assistant" &&
          message.toolCalls?.length
        )
      ) {
        throw new Error(
          "Tool calling is not supported yet"
        );
      }

      return {
        role: message.role,
        content: message.content
      };
    });

    const url =
      this.config.baseURL.replace(/\/+$/, "") +
      "/chat/completions";

    const response = await fetch(url, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
        Accept: stream
          ? "text/event-stream"
          : "application/json"
      },

      body: JSON.stringify({
        model: this.model,
        messages: apiMessages,
        stream
      }),

      signal: AbortSignal.timeout(120000)
    });

    if (!response.ok) {
      throw new Error(
        `Model API error: HTTP ${response.status}`
      );
    }

    return response;
  }

  async complete(
    messages: Message[]
  ): Promise<AssistantMessage> {

    const response = await this.request(
      messages, false
    );

    const data =
      await response.json() as CompletionResponse;

    const content =
      data.choices?.[0]?.message?.content;

    if (typeof content !== "string") {
      throw new Error("Invalid model response");
    }

    return {
      role: "assistant",
      content
    };
  }

  async *stream(
    messages: Message[]
  ): AsyncGenerator<string> {

    const response = await this.request(
      messages, true
    );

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

    let finished = false;

    for await (const data of parseSSE(response.body)) {
      if (data === "[DONE]") {
        return;
      }

      const chunk = JSON.parse(data) as StreamChunk;

      if (chunk.error) {
        throw new Error(
          chunk.error.message ?? "Model stream error"
        );
      }

      const choice = chunk.choices?.[0];
      const content = choice?.delta?.content;

      if (typeof content === "string" && content) {
        yield content;
      }

      if (choice?.finish_reason) {
        finished = true;
      }
    }

    if (!finished) {
      throw new Error("Model stream ended unexpectedly");
    }
  }
}
