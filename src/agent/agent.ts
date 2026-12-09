
import { AgentEventBus } from "./events.js";
import { randomUUID } from "node:crypto";
import { AgentState } from "./state.js";
import type { AgentStatus } from "./state.js";
import type { AgentEventPayload } from "./events.js";
import { RunControl } from "./control.js";
import { ContextBuilder } from "../context/builder.js";
import type { ContextConfig } from "../context/types.js";

import { ContextCompactor } from "../context/compaction.js";

import {
  ArtifactStore,
  ToolResultOffloader
} from "../context/offload.js";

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
import { ToolRegistry } from "../tools/registry.js";

export interface AgentOptions {
  maxTurns?: number;
  systemPrompt?: string;
  context?: Partial<ContextConfig>;
  sessionId?: string;
  initialMessages?: Message[];
  artifactStore?: ArtifactStore;
}

export class Agent {
  readonly events = new AgentEventBus();

  private readonly messages: Message[];

  private readonly maxTurns: number;

  readonly sessionId: string;

  private readonly state = new AgentState();

  private runId = "";
  private turnId: string | undefined;

  private activeRun = false;
  
  private control: RunControl | undefined;

  private requireControl(): RunControl {
    if (!this.control) {
      throw new Error("No active run");
    }

    return this.control;
  }

  abort(): boolean {
    if (
      !this.activeRun ||
      !this.control ||
      !this.state.isRunning ||
      this.control.signal.aborted
    ) {
      return false;
    }

    this.control.abort();

    this.emit({
      type: "abort_requested"
    });

    return true;
  }

  steer(prompt: string): void {
    if (!this.activeRun || !this.state.isRunning) {
      throw new Error("No active run");
    }

    this.requireControl().steer(prompt);

    this.emit({
      type: "steering_queued",
      prompt
    });
  }

  private readonly registry: ToolRegistry;

  private readonly contextBuilder: ContextBuilder;

  private readonly compactor?: ContextCompactor;

  private currentRunStart = 0;

  constructor(
    private readonly provider: ModelProvider,
    tools: Tool[] = [],
    options: AgentOptions = {}
  ){
    this.registry = new ToolRegistry(tools);
    this.sessionId = options.sessionId ?? randomUUID();
    this.maxTurns = options.maxTurns ?? 10;

    this.contextBuilder = new ContextBuilder({
      contextWindow: 32000,
      reservedOutputTokens: 4096,
      safetyMargin: 2048,

      ...options.context
    });

    if (options.artifactStore) {
      this.compactor = new ContextCompactor(
        this.contextBuilder,
        provider,
        new ToolResultOffloader(
          options.artifactStore
        )
      );
    }

    if (
      !Number.isSafeInteger(this.maxTurns) ||
      this.maxTurns < 1
    ) {
      throw new Error("maxTurns must be a positive integer");
    }

    
    if (options.initialMessages !== undefined) {
      if (
        options.initialMessages.length === 0 ||
        options.initialMessages[0]?.role !== "system"
      ) {
        throw new Error(
          "Invalid initial message history"
        );
      }

      this.messages = structuredClone(
        options.initialMessages
      );

    } else {
      this.messages = [
        {
          role: "system",
          content:
            options.systemPrompt ??
            "You are Mini Pi. Use tools when necessary."
        }
      ];
    }

  }

  // Invoke the model and collect streaming events.
  private async callModel(): Promise<AssistantMessage> {
    this.emit({
      type: "model_start",
      model: this.provider.model
    });

    let content = "";
    const toolCalls: ToolCall[] = [];

    const tools = this.registry.list();

    const context = this.compactor
      ? await this.compactor.build(
          this.getMessages(),
          tools,
          this.currentRunStart,
          this.requireControl().signal
        )

      : {
          ...this.contextBuilder.build(
            this.getMessages(),
            tools,
            this.currentRunStart
          ),
          compacted: false
        };

    this.requireControl().check();

    if (context.compacted) {
      this.emit({
        type: "context_compacted",
        estimatedTokens:
          context.stats.estimatedInputTokens
      });
    }

    this.emit({
      type: "context_built",
      stats: context.stats
    });

    for await (
      const event of this.provider.stream(
        context.messages,
        tools,
        this.requireControl().signal
      )
    ) {
      this.requireControl().check();

      switch (event.type) {
        case "text_delta":
          content += event.text;

          this.emit({
            type: "text_delta",
            text: event.text
          });

          break;

        case "tool_call":
          toolCalls.push(event.call);
          break;
      }
    }

    this.requireControl().check();

    const response: AssistantMessage = {
      role: "assistant",
      content,
      ...(toolCalls.length ? { toolCalls } : {})
    };

    this.messages.push(response);

    this.emit({
      type: "model_end",
      content
    });

    return response;
  }

  // Execute one tool call.
  private async executeTool(
    call: ToolCall
  ): Promise<ToolMessage> {
    this.emit({
      type: "tool_start",
      toolCallId: call.id,
      name: call.name,
      arguments: call.arguments
    });

    let content: string;
    let isError = false;

    try {
      content = await this.registry.execute(
        call,
        this.requireControl().signal
      );

    } catch (error) {
      this.requireControl().check();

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

    this.emit({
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
    const control = this.requireControl();

    for (
      let turn = 1;
      turn <= this.maxTurns;
      turn++
    ) {
      control.check();

      this.turnId = `${this.runId}:${turn}`;

      const start = Date.now();

      let toolCallCount = 0;

      let status:
        | "continue"
        | "completed"
        | "error" = "error";

      try {
        this.emit({
          type: "turn_start",
          turn,
          maxTurns: this.maxTurns
        });

        control.check();

        const response = await this.callModel();

        control.check();

        const calls = response.toolCalls ?? [];

        toolCallCount = calls.length;

        if (calls.length === 0) {
          if (this.applySteering()) {
            status = "continue";
            continue;
          }

          status = "completed";
          return response;
        }

        if (turn === this.maxTurns) {
          throw new MaxTurnsExceededError(
            this.maxTurns
          );
        }

        this.transition("executing");

        control.check();

        await this.executeBatch(calls);

        control.check();

        this.transition("thinking");

        this.applySteering();

        status = "continue";

      } finally {
        this.emit({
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

  private emit(event: AgentEventPayload): void {
    this.events.emit({
      ...event,
      sessionId: this.sessionId,
      runId: this.runId,
      ...(this.turnId
        ? { turnId: this.turnId }
        : {}),
      timestamp: Date.now()
    });
  }

  private transition(next: AgentStatus): void {
    const from = this.state.status;

    this.state.transition(next);

    this.emit({
      type: "state_change",
      from,
      to: next
    });
  }

  get status(): AgentStatus {
    return this.state.status;
  }

  get isRunning(): boolean {
    return this.activeRun;
  }


 
  async run(prompt: string): Promise<AssistantMessage> {
    if (this.activeRun) {
      throw new AgentBusyError();
    }

    this.activeRun = true;
    this.runId = randomUUID();
    this.turnId = undefined;

    const control = new RunControl();
    this.control = control;

    const start = Date.now();
    const checkpoint = this.messages.length;

    this.currentRunStart = checkpoint;

    try {
      this.transition("thinking");

      this.emit({
        type: "agent_start",
        prompt
      });

      control.check();

      this.messages.push({
        role: "user",
        content: prompt
      });

      const result = await this.loop();

      control.check();

      this.turnId = undefined;

      this.transition("completed");

      return result;

    } catch (error) {
      this.messages.length = checkpoint;

      if (control.signal.aborted) {
        this.transition("aborted");

        this.emit({
          type: "agent_aborted"
        });
      } else {
        this.transition("failed");

        this.emit({
          type: "agent_error",
          message: String(error)
        });
      }

      throw error;

    } finally {
      try {
        this.turnId = undefined;

        this.emit({
          type: "agent_end",
          durationMs: Date.now() - start
        });

      } finally {
        this.control = undefined;
        this.activeRun = false;
      }
    }
  }


  private async executeBatch(
    calls: ToolCall[]
  ): Promise<void> {
    const maxConcurrency = 4;

    const parallel = calls.every(call =>
      this.registry.canRunInParallel(call.name)
    );

    if (!parallel) {
      for (const call of calls) {
        this.requireControl().check();
        this.messages.push(
          await this.executeTool(call)
        );
      }

      return;
    }

    for (
      let i = 0;
      i < calls.length;
      i += maxConcurrency
    ) {
      this.requireControl().check();
      const batch = calls.slice(
        i,
        i + maxConcurrency
      );

      const results = await Promise.allSettled(
        batch.map(call => this.executeTool(call))
      );

      for (const result of results) {
        if (result.status === "rejected") {
          throw result.reason;
        }

        this.messages.push(result.value);
      }
    }
  }

  private applySteering(): boolean {
    const prompts =
      this.requireControl().drainSteering();

    if (prompts.length === 0) {
      return false;
    }

    for (const prompt of prompts) {
      this.messages.push({
        role: "user",
        content: prompt
      });
    }

    this.emit({
      type: "steering_applied",
      count: prompts.length
    });

    return true;
  }

  getMessages(): Message[] {
    return structuredClone(this.messages);
  }
}
