
import type { Tool } from "../tools/types.js";

import type {
  Extension,
  RunHookContext,
  RunOutcome,
  ToolHookContext,
  ToolOutcome
} from "./types.js";

import { executeHook, HOOK_TIMEOUT_MS } from "./execution.js";

export class ExtensionManager {
  private readonly extensions: Extension[];

  constructor(
    extensions: Extension[] = [],

    private readonly hookTimeoutMs: number =
      HOOK_TIMEOUT_MS
  ) {
    if (
      !Number.isSafeInteger(hookTimeoutMs) ||
      hookTimeoutMs <= 0
    ) {
      throw new Error("Invalid hook timeout");
    }

    const names = new Set<string>();

    for (const extension of extensions) {
      if (
        !extension.name.trim() ||
        names.has(extension.name)
      ) {
        throw new Error(
          `Invalid or duplicate extension: ${extension.name}`
        );
      }

      names.add(extension.name);
    }

    this.extensions = [...extensions];
  }

  getTools(): Tool[] {
    return this.extensions.flatMap(
      extension => [...(extension.tools ?? [])]
    );
  }

  async beforeRun(
    context: RunHookContext
  ): Promise<void> {
    for (const extension of this.extensions) {
      const hook = extension.hooks?.beforeRun;

      if (!hook) continue;

      await executeHook(
        signal => hook({ ...context, signal }),
        context.signal,
        this.hookTimeoutMs
      );
    }
  }

  async afterRun(
    context: RunHookContext,
    outcome: RunOutcome
  ): Promise<void> {
    for (const extension of this.extensions) {
      const hook = extension.hooks?.afterRun;

      if (!hook) continue;

      try {
        // Observation hooks get an independent
        // timeout, not the already-cancelled run
        // signal, so cleanup still has a chance.
        await executeHook(
          signal => hook(
            { ...context, signal },
            { ...outcome }
          ),
          undefined,
          this.hookTimeoutMs
        );

      } catch (error) {
        console.error(
          `[Extension ${extension.name}] ` +
          "afterRun failed",
          error
        );
      }
    }
  }

  private async beforeToolCall(
    context: ToolHookContext
  ): Promise<void> {
    for (const extension of this.extensions) {
      const hook = extension.hooks?.beforeToolCall;

      if (!hook) continue;

      await executeHook(
        signal => hook({
          ...context,
          args: structuredClone(context.args),
          signal
        }),
        context.signal,
        this.hookTimeoutMs
      );
    }
  }

  private async afterToolCall(
    context: ToolHookContext,
    outcome: ToolOutcome
  ): Promise<void> {
    for (const extension of this.extensions) {
      const hook = extension.hooks?.afterToolCall;

      if (!hook) continue;

      try {
        await executeHook(
          signal => hook(
            {
              ...context,
              args: structuredClone(context.args),
              signal
            },
            { ...outcome }
          ),
          undefined,
          this.hookTimeoutMs
        );

      } catch (error) {
        console.error(
          `[Extension ${extension.name}] ` +
          "afterToolCall failed",
          error
        );
      }
    }
  }

  wrapTool(
    tool: Tool,
    sessionId: string
  ): Tool {
    return {
      ...tool,

      execute: async (args, signal) => {
        const context: ToolHookContext = {
          sessionId,
          name: tool.name,
          args: structuredClone(args),
          signal
        };

        signal?.throwIfAborted();

        await this.beforeToolCall(context);

        signal?.throwIfAborted();

        const startedAt = Date.now();

        let success = false;

        try {
          const result = await tool.execute(
            args,
            signal
          );

          success = true;

          return result;

        } finally {
          await this.afterToolCall(context, {
            success,
            durationMs: Date.now() - startedAt
          });
        }
      }
    };
  }
}
