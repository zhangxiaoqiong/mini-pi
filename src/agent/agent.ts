
import { AgentEventBus } from "./events.js";

import {
  MaxTurnsExceededError,
  AgentBusyError
} from "./errors.js";

import type {
  ModelProvider
} from "../ai/provider.js";

import type {
  Message,
  AssistantMessage,
  ToolMessage,
  ToolCall
} from "../ai/types.js";

import type { Tool } from "../tools/types.js";

export interface AgentOptions {
  maxTurns?: number;
  systemPrompt?: string;
}

export class Agent {
  readonly events = new AgentEventBus();

  private readonly messages: Message[];

  private readonly maxTurns: number;

  private running = false;

  constructor(
    private readonly provider: ModelProvider,
    private readonly tools: Tool[] = [],
    options: AgentOptions = {}
  ) {
    this.maxTurns = options.maxTurns ?? 10;

    if (
      !Number.isSafeInteger(this.maxTurns) ||
      this.maxTurns < 1
    ) {
      throw new Error("maxTurns must be a positive integer");
    }

    this.messages = [
      {
        role: "system",
        content:
          options.systemPrompt ??
          "You are Mini Pi. Use tools when necessary."
      }
    ];
  }

  // Invoke the model and collect streaming events.
  private async callModel(): Promise<AssistantMessage> {
    this.events.emit({
      type: "model_start",
      model: this.provider.model
    });

    let content = "";
    const toolCalls: ToolCall[] = [];

    for await (
      const event of this.provider.stream(
        this.getMessages(),
        this.tools
      )
    ) {
      switch (event.type) {
        case "text_delta":
          content += event.text;

          this.events.emit({
            type: "text_delta",
            text: event.text
          });

          break;

        case "tool_call":
          toolCalls.push(event.call);
          break;
      }
    }

    const response: AssistantMessage = {
      role: "assistant",
      content,
      ...(toolCalls.length ? { toolCalls } : {})
    };

    this.messages.push(response);

    this.events.emit({
      type: "model_end",
      content
    });

    return response;
  }

  // Execute one tool call.
  private async executeTool(
    call: ToolCall
  ): Promise<ToolMessage> {
    this.events.emit({
      type: "tool_start",
      toolCallId: call.id,
      name: call.name,
      arguments: call.arguments
    });

    let content: string;
    let isError = false;

    try {
      const tool = this.tools.find(
        tool => tool.name === call.name
      );

      if (!tool) {
        throw new Error(`Unknown tool: ${call.name}`);
      }

      content = await tool.execute(call.arguments);

    } catch (error) {
      isError = true;

      content = JSON.stringify({
        error: String(error)
      });
    }

    const result: ToolMessage = {
      role: "tool",
      toolCallId: call.id,
      content,
      isError
    };

    this.events.emit({
      type: "tool_end",
      toolCallId: call.id,
      name: call.name,
      content,
      isError
    });

    return result;
  }

  // Core agent loop.
  private async loop(): Promise<AssistantMessage> {
    for (
      let turn = 1;
      turn <= this.maxTurns;
      turn++
    ) {
      const start = Date.now();

      let toolCallCount = 0;

      let status:
        | "continue"
        | "completed"
        | "error" = "error";

      try {
        this.events.emit({
          type: "turn_start",
          turn,
          maxTurns: this.maxTurns
        });

        const response = await this.callModel();

        const calls = response.toolCalls ?? [];

        toolCallCount = calls.length;

        // No tool calls: the agent has finished.
        if (calls.length === 0) {
          status = "completed";

          return response;
        }

        // Do not execute tools if there is no
        // remaining turn to process their results.
        if (turn === this.maxTurns) {
          throw new MaxTurnsExceededError(
            this.maxTurns
          );
        }

        // Execute tools sequentially.
        for (const call of calls) {
          const result = await this.executeTool(call);

          this.messages.push(result);
        }

        status = "continue";

      } finally {
        this.events.emit({
          type: "turn_end",
          turn,
          toolCalls: toolCallCount,
          durationMs: Date.now() - start,
          status
        });
      }
    }

    throw new MaxTurnsExceededError(this.maxTurns);
  }

  async run(prompt: string): Promise<AssistantMessage> {
    if (this.running) {
      throw new AgentBusyError();
    }

    this.running = true;

    const start = Date.now();
    const checkpoint = this.messages.length;

    try {
      this.events.emit({
        type: "agent_start",
        prompt
      });

      this.messages.push({
        role: "user",
        content: prompt
      });

      return await this.loop();

    } catch (error) {
      // Restore the message history.
      this.messages.length = checkpoint;

      this.events.emit({
        type: "agent_error",
        message: String(error)
      });

      throw error;

    } finally {
      try {
        this.events.emit({
          type: "agent_end",
          durationMs: Date.now() - start
        });
      } finally {
        this.running = false;
      }
    }
  }

  get isRunning(): boolean {
    return this.running;
  }

  getMessages(): Message[] {
    return structuredClone(this.messages);
  }
}
