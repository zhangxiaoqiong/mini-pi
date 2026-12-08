
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface Tool extends ToolDefinition {
  readonly concurrency?: "parallel" | "serial";

  execute(
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<string>;
}
