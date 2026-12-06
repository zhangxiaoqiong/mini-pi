
import { AgentEventBus } from "./events.js";
import type {
  Message,
  AssistantMessage
} from "../ai/types.js";

import { setTimeout as sleep } from "node:timers/promises";

export class Agent {
  readonly events = new AgentEventBus();

  private messages: Message[] = [
    {
      role: "system",
      content: "You are Mini Pi."
    }
  ];

  async run(prompt: string): Promise<AssistantMessage> {
    const start = Date.now();

    this.events.emit({
      type: "agent_start",
      prompt
    });

    try {
      this.messages.push({
        role: "user",
        content: prompt
      });

      this.events.emit({
        type: "model_start",
        model: "mock-llm"
      });

      // Simulate model streaming.
      const chunks = [
        "Hello, ",
        "I am ",
        "Mini Pi. ",
        `Your task is: ${prompt}`
      ];

      let content = "";

      for (const chunk of chunks) {
        await sleep(300);

        content += chunk;

        this.events.emit({
          type: "text_delta",
          text: chunk
        });
      }

      const response: AssistantMessage = {
        role: "assistant",
        content
      };

      this.messages.push(response);

      this.events.emit({
        type: "model_end",
        content
      });

      return response;

    } catch (error) {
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
