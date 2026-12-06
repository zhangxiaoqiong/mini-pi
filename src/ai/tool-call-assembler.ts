
import type { ToolCall } from "./types.js";

export interface ToolCallDelta {
  index: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

export class ToolCallAssembler {
  private readonly calls =
    new Map<number, PendingToolCall>();

  add(delta: ToolCallDelta): void {
    if (
      !Number.isInteger(delta.index) ||
      delta.index < 0
    ) {
      throw new Error("Invalid tool call index");
    }

    const call = this.calls.get(delta.index) ?? {
      id: "",
      name: "",
      arguments: ""
    };

    if (delta.id) {
      call.id = delta.id;
    }

    if (delta.function?.name) {
      call.name += delta.function.name;
    }

    if (delta.function?.arguments) {
      call.arguments += delta.function.arguments;
    }

    this.calls.set(delta.index, call);
  }

  build(): ToolCall[] {
    return [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => {
        if (!call.id || !call.name) {
          throw new Error("Incomplete tool call");
        }

        const args: unknown =
          JSON.parse(call.arguments);

        if (
          typeof args !== "object" ||
          args === null ||
          Array.isArray(args)
        ) {
          throw new Error(
            "Tool arguments must be an object"
          );
        }

        return {
          id: call.id,
          name: call.name,
          arguments: args as Record<string, unknown>
        };
      });
  }
}
