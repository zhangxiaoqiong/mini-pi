
import { AgentEventBus } from "./events.js";
import type { ModelProvider } from "../ai/provider.js";

import type {
  Message,
  AssistantMessage
} from "../ai/types.js";

export class Agent {
  readonly events = new AgentEventBus();

  private messages: Message[] = [
    {
      role: "system",
      content: "You are Mini Pi."
    }
  ];

  constructor(
    private readonly provider: ModelProvider
  ) {}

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
        model: this.provider.model
      });

      let content = "";

      for await (
        const text of this.provider.stream(
          this.getMessages()
        )
      ) {
        content += text;

        this.events.emit({
          type: "text_delta",
          text
        });
      }

      const response: AssistantMessage = {
        role: "assistant",
        content
      };

      this.messages.push(response);


      this.events.emit({
        type: "model_end",
        content: response.content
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
