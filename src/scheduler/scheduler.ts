
import type {
  TaskDefinition,
  TaskExecutor,
  TaskResult
} from "./types.js";

export class TaskScheduler {
  constructor(
    private readonly maxConcurrency = 2
  ) {
    if (
      !Number.isSafeInteger(maxConcurrency) ||
      maxConcurrency < 1 ||
      maxConcurrency > 4
    ) {
      throw new Error("Invalid task concurrency");
    }
  }

  private validate(
    tasks: TaskDefinition[]
  ): void {
    if (tasks.length === 0 || tasks.length > 8) {
      throw new Error("Invalid task count");
    }

    const map = new Map<
      string,
      TaskDefinition
    >();

    for (const task of tasks) {
      if (
        !/^[a-zA-Z0-9_-]{1,40}$/.test(task.id) ||
        map.has(task.id)
      ) {
        throw new Error(
          `Invalid task ID: ${task.id}`
        );
      }

      if (
        !task.prompt.trim() ||
        Buffer.byteLength(
          task.prompt,
          "utf8"
        ) > 4096
      ) {
        throw new Error(
          `Invalid task prompt: ${task.id}`
        );
      }

      if (
        new Set(task.dependsOn).size !==
        task.dependsOn.length
      ) {
        throw new Error(
          `Duplicate dependency: ${task.id}`
        );
      }

      map.set(task.id, task);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (id: string): void => {
      if (visited.has(id)) return;

      if (visiting.has(id)) {
        throw new Error(
          `Circular dependency: ${id}`
        );
      }

      const task = map.get(id);

      if (!task) {
        throw new Error(
          `Unknown dependency: ${id}`
        );
      }

      visiting.add(id);

      for (const dependency of task.dependsOn) {
        visit(dependency);
      }

      visiting.delete(id);
      visited.add(id);
    };

    for (const task of tasks) {
      visit(task.id);
    }
  }

  async run(
    definitions: TaskDefinition[],
    executor: TaskExecutor,
    signal: AbortSignal =
      new AbortController().signal
  ): Promise<TaskResult[]> {
    const tasks = structuredClone(definitions);

    this.validate(tasks);

    const results = new Map<string, TaskResult>(
      tasks.map(task => [
        task.id,
        {
          taskId: task.id,
          status: "pending"
        }
      ])
    );

    while (true) {
      const pending = tasks.filter(
        task =>
          results.get(task.id)?.status ===
          "pending"
      );

      if (pending.length === 0) {
        break;
      }

      if (signal.aborted) {
        for (const task of pending) {
          results.set(task.id, {
            taskId: task.id,
            status: "cancelled",
            finishedAt: Date.now()
          });
        }

        break;
      }

      // Propagate failed, skipped, or cancelled
      // dependencies to downstream tasks.
      let skipped = false;

      for (const task of pending) {
        const blocked = task.dependsOn.some(
          id => {
            const status =
              results.get(id)?.status;

            return (
              status === "failed" ||
              status === "skipped" ||
              status === "cancelled"
            );
          }
        );

        if (blocked) {
          results.set(task.id, {
            taskId: task.id,
            status: "skipped",
            error:
              "Dependency did not complete",
            finishedAt: Date.now()
          });

          skipped = true;
        }
      }

      const remaining = tasks.filter(
        task =>
          results.get(task.id)?.status ===
          "pending"
      );

      const ready = remaining
        .filter(task =>
          task.dependsOn.every(
            id =>
              results.get(id)?.status ===
              "completed"
          )
        )
        .slice(0, this.maxConcurrency);

      if (ready.length === 0) {
        if (remaining.length === 0) break;

        if (skipped) continue;

        throw new Error(
          "Scheduler cannot make progress"
        );
      }

      await Promise.allSettled(
        ready.map(async task => {
          const startedAt = Date.now();

          results.set(task.id, {
            taskId: task.id,
            status: "running",
            startedAt
          });

          try {
            signal.throwIfAborted();

            const dependencies = new Map<
              string,
              TaskResult
            >(
              task.dependsOn.map(id => [
                id,
                structuredClone(
                  results.get(id)!
                )
              ])
            );

            const output = await executor(
              structuredClone(task),
              dependencies,
              signal
            );

            signal.throwIfAborted();

            results.set(task.id, {
              taskId: task.id,
              status: "completed",
              output,
              startedAt,
              finishedAt: Date.now()
            });

          } catch (error) {
            results.set(task.id, {
              taskId: task.id,
              status: signal.aborted
                ? "cancelled"
                : "failed",
              error: String(error).slice(0, 500),
              startedAt,
              finishedAt: Date.now()
            });
          }
        })
      );
    }

    return tasks.map(
      task => results.get(task.id)!
    );
  }
}
