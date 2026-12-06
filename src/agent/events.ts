
import { EventEmitter } from "node:events";

// Agent lifecycle events.
export type AgentEvent =
  | { type: "agent_start"; prompt: string }
  | { type: "model_start"; model: string }
  | { type: "text_delta"; text: string }
  | { type: "model_end"; content: string }
  | { type: "agent_error"; message: string }
  | { type: "agent_end"; durationMs: number }
  | {
      type: "tool_start";
      toolCallId: string;
      name: string;
      arguments: Record<string, unknown>;
    }
  | {
      type: "tool_end";
      toolCallId: string;
      name: string;
      content: string;
      isError: boolean;
    }
  ;

// Agent event listener.
export type AgentEventListener = (
  event: AgentEvent
) => void;

// In-process event bus.
export class AgentEventBus {
  private readonly emitter = new EventEmitter();

  subscribe(listener: AgentEventListener): () => void {
    this.emitter.on("event", listener);

    return () => {
      this.emitter.off("event", listener);
    };
  }

  emit(event: AgentEvent): void {
    this.emitter.emit("event", event);
  }
}
