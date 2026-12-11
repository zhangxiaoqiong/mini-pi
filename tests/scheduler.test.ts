
import test from "node:test";
import assert from "node:assert/strict";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  TaskScheduler
} from "../src/scheduler/scheduler.js";

import type {
  TaskDefinition
} from "../src/scheduler/types.js";

function task(
  id: string,
  dependsOn: string[] = []
): TaskDefinition {
  return {
    id,
    prompt: `Analyze ${id}`,
    dependsOn
  };
}

test("Scheduler rejects invalid DAGs", async () => {
  const scheduler = new TaskScheduler();

  const invalidPlans = [
    [task("A"), task("A")],
    [task("A", ["missing"])],
    [task("A", ["B"]), task("B", ["A"])],
    [task("A", ["A"])],
    [task("A"), task("B", ["A", "A"])]
  ];

  let executed = 0;

  for (const plan of invalidPlans) {
    await assert.rejects(
      () => scheduler.run(plan, async () => {
        executed++;
        return "Done";
      })
    );
  }

  assert.equal(executed, 0);
});

test("Scheduler respects dependency ordering", async () => {
  const scheduler = new TaskScheduler(2);

  const results = await scheduler.run(
    [
      task("C", ["A", "B"]),
      task("A"),
      task("B")
    ],

    async (current, dependencies) => {
      if (current.id === "C") {
        assert.equal(
          dependencies.get("A")?.output,
          "Result A"
        );

        assert.equal(
          dependencies.get("B")?.output,
          "Result B"
        );
      }

      return `Result ${current.id}`;
    }
  );

  assert.ok(
    results.every(
      result => result.status === "completed"
    )
  );

  assert.equal(results[0].output, "Result C");
});

test("Scheduler limits concurrent execution", async () => {
  const scheduler = new TaskScheduler(2);

  let running = 0;
  let peak = 0;

  const results = await scheduler.run(
    [task("A"), task("B"), task("C")],

    async () => {
      running++;
      peak = Math.max(peak, running);

      try {
        await sleep(20);
        return "Done";

      } finally {
        running--;
      }
    }
  );

  assert.equal(peak, 2);

  assert.ok(
    results.every(
      result => result.status === "completed"
    )
  );
});

test("Failed tasks skip downstream dependencies", async () => {
  const scheduler = new TaskScheduler(2);

  const results = await scheduler.run(
    [
      task("A"),
      task("B", ["A"]),
      task("C", ["B"]),
      task("D")
    ],

    async current => {
      if (current.id === "A") {
        throw new Error("Task A failed");
      }

      return "Done";
    }
  );

  assert.deepEqual(
    results.map(result => result.status),
    ["failed", "skipped", "skipped", "completed"]
  );
});

test("Cancellation stops running and pending tasks", async () => {
  const scheduler = new TaskScheduler(1);

  const controller = new AbortController();

  const executed: string[] = [];

  const results = await scheduler.run(
    [task("A"), task("B")],

    async (current, _dependencies, signal) => {
      executed.push(current.id);

      controller.abort();

      signal.throwIfAborted();

      return "Done";
    },

    controller.signal
  );

  assert.deepEqual(executed, ["A"]);

  assert.deepEqual(
    results.map(result => result.status),
    ["cancelled", "cancelled"]
  );
});

test("Dependency results are cloned for executors", async () => {
  const scheduler = new TaskScheduler(2);

  const results = await scheduler.run(
    [task("A"), task("B", ["A"])],

    async (current, dependencies) => {
      if (current.id === "B") {
        const dependency =
          dependencies.get("A");

        assert.ok(dependency);
        dependency.output = "mutated";
      }

      return `Result ${current.id}`;
    }
  );

  assert.equal(
    results[0].output,
    "Result A"
  );
  assert.equal(
    results[1].status,
    "completed"
  );
});
