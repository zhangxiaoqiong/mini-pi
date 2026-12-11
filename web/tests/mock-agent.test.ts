import test from "node:test";
import assert from "node:assert/strict";

import { mockAgentStream } from "../src/lib/mock-agent";
import type { UIEvent } from "../src/lib/types";

test("mock stream emits ordered events and no run_start", async () => {
  const events: UIEvent[] = [];

  for await (const event of mockAgentStream(
    "run-1",
    new AbortController().signal
  )) {
    events.push(event);
  }

  assert.deepEqual(
    events.map(event => event.type),
    [
      "text_delta",
      "tool_start",
      "tool_end",
      "text_delta",
      "tool_start",
      "tool_end",
      "text_delta",
      "run_end"
    ]
  );

  assert.ok(
    events.every(event => event.runId === "run-1")
  );

  const terminal = events.at(-1);

  assert.equal(terminal?.type, "run_end");
  assert.equal(
    terminal?.type === "run_end"
      ? terminal.status
      : undefined,
    "completed"
  );
});

test("mock stream stops when the run is aborted", async () => {
  const controller = new AbortController();
  const seen: string[] = [];

  await assert.rejects(
    async () => {
      for await (const event of mockAgentStream(
        "run-1",
        controller.signal
      )) {
        seen.push(event.type);

        if (event.type === "tool_start") {
          controller.abort();
        }
      }
    },
    { name: "AbortError" }
  );

  assert.ok(seen.includes("tool_start"));
  assert.ok(!seen.includes("run_end"));
});
