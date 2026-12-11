
export type TaskStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "cancelled";

export interface TaskDefinition {
  id: string;
  prompt: string;
  dependsOn: string[];
}

export interface TaskResult {
  taskId: string;
  status: TaskStatus;

  output?: string;
  error?: string;

  startedAt?: number;
  finishedAt?: number;
}

export type TaskExecutor = (
  task: TaskDefinition,
  dependencies: ReadonlyMap<string, TaskResult>,
  signal: AbortSignal
) => Promise<string>;
