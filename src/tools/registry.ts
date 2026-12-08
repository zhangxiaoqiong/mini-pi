
import { Ajv, type ValidateFunction } from "ajv";

import type {
  Tool,
  ToolDefinition
} from "./types.js";

import type { ToolCall } from "../ai/types.js";

interface RegisteredTool {
  tool: Tool;
  validate: ValidateFunction;
}

export class ToolRegistry {
  private readonly ajv = new Ajv({
    allErrors: true,
    strict: true
  });

  private readonly tools =
    new Map<string, RegisteredTool>();

  constructor(tools: Tool[] = []) {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  register(tool: Tool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(
        `Tool already registered: ${tool.name}`
      );
    }

    const validate = this.ajv.compile(
      tool.parameters
    );

    this.tools.set(tool.name, {
      tool,
      validate
    });
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  canRunInParallel(name: string): boolean {
    return (
      this.tools.get(name)?.tool.concurrency
      === "parallel"
    );
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()].map(
      ({ tool }) => ({
        name: tool.name,
        description: tool.description,
        parameters: structuredClone(tool.parameters)
      })
    );
  }

  async execute(
    call: ToolCall,
    signal?: AbortSignal
  ): Promise<string> {
    signal?.throwIfAborted();

    const entry = this.tools.get(call.name);

    if (!entry) {
      throw new Error(`Unknown tool: ${call.name}`);
    }

    if (!entry.validate(call.arguments)) {
      throw new Error(
        "Invalid tool arguments: " +
        this.ajv.errorsText(entry.validate.errors)
      );
    }

    signal?.throwIfAborted();

    const result = await entry.tool.execute(
      call.arguments,
      signal
    );

    signal?.throwIfAborted();

    return result;
  }
}
