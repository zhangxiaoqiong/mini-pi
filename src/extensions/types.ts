
import type { Tool } from "../tools/types.js";

export interface RunHookContext {
  readonly sessionId: string;
  readonly prompt: string;

  readonly signal: AbortSignal;
}

export interface RunOutcome {
  status:
    | "completed"
    | "failed"
    | "aborted"
    | "persistence_failed";
}

export interface ToolHookContext {
  readonly sessionId: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly signal?: AbortSignal;
}

export interface ToolOutcome {
  success: boolean;
  durationMs: number;
}

export interface ExtensionHooks {
  beforeRun?(
    context: RunHookContext
  ): void | Promise<void>;

  afterRun?(
    context: RunHookContext,
    outcome: RunOutcome
  ): void | Promise<void>;

  beforeToolCall?(
    context: ToolHookContext
  ): void | Promise<void>;

  afterToolCall?(
    context: ToolHookContext,
    outcome: ToolOutcome
  ): void | Promise<void>;
}

export interface Extension {
  name: string;

  tools?: readonly Tool[];

  hooks?: ExtensionHooks;
}
