
import type { AgentStatus } from "./state.js";
import type {
  ContextStats
} from "../context/types.js";
import { EventEmitter } from "node:events";

export type AgentEventPayload =
  | {
      type: "agent_start";
      prompt: string;
    }
  | {
      type: "turn_start";
      turn: number;
      maxTurns: number;
    }
  | {
      type: "model_start";
      model: string;
    }
  | {
      type: "text_delta";
      text: string;
    }
  | {
      type: "model_end";
      content: string;
    }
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
  | {
      type: "turn_end";
      turn: number;
      toolCalls: number;
      durationMs: number;
      status: "continue" | "completed" | "error";
    }
  | {
      type: "state_change";
      from: AgentStatus;
      to: AgentStatus;
    }
  | {
      type: "abort_requested";
    }
  | {
      type: "steering_queued";
      prompt: string;
    }
  | {
      type: "steering_applied";
      count: number;
    }
  | {
      type: "agent_aborted";
    }
  | {
      type: "context_built";
      stats: ContextStats;
    }
  | {
      type: "context_compacted";
      estimatedTokens: number;
    }
  | {
      type: "agent_error";
      message: string;
    }
  | {
      type: "agent_end";
      durationMs: number;
    };

export interface EventContext {
  sessionId: string;
  runId: string;
  turnId?: string;
  timestamp: number;
}

export type AgentEvent =
  AgentEventPayload & EventContext;

export type AgentEventListener = (
  event: AgentEvent
) => void;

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
