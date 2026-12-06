
import { AgentEventBus } from "./events.js";

import type { ModelProvider } from "../ai/provider.js";

import type {
  Message,
  AssistantMessage,
  ToolMessage,
  ToolCall
} from "../ai/types.js";

import type { Tool } from "../tools/types.js";

export class Agent {
  readonly events = new AgentEventBus();

  private messages: Message[] = [
    {
      role: "system",
      content:
        "You are Mini Pi. Use tools when necessary."
    }
  ];

  constructor(
    private readonly provider: ModelProvider,
    private readonly tools: Tool[] = []
  ) {}

  private async callModel(
    tools: Tool[]
  ): Promise<AssistantMessage> {

    this.events.emit({
      type: "model_start",
      model: this.provider.model
    });

    let content = "";
    const toolCalls: ToolCall[] = [];

    for await (
      const event of this.provider.stream(
        this.getMessages(),
        tools
      )
    ) {
      if (event.type === "text_delta") {
        content += event.text;

        this.events.emit({
          type: "text_delta",
          text: event.text
        });
      }

      if (event.type === "tool_call") {
        toolCalls.push(event.call);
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

  async run(prompt: string): Promise<AssistantMessage> {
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

      // First model invocation.
      const response = await this.callModel(
        this.tools
      );

      if (!response.toolCalls?.length) {
        return response;
      }

      // Execute one batch of tool calls.
      for (const call of response.toolCalls) {
        const result = await this.executeTool(call);

        this.messages.push(result);
      }

      // Second model invocation.
      // No further tools are offered.
      const finalResponse = await this.callModel([]);

      if (finalResponse.toolCalls?.length) {
        throw new Error(
          "Unexpected additional tool calls"
        );
      }

      return finalResponse;

    } catch (error) {
      // Restore message history on failure.
      this.messages.length = checkpoint;

      this.events.emit({
        type: "agent_error",
        message: String(error)
      });

      throw error;

    } finally {
      this.events.emit({
        type: "agent_end",
        durationMs: Date.now() - start
      });
    }
  }

  getMessages(): Message[] {
    return structuredClone(this.messages);
  }
}
