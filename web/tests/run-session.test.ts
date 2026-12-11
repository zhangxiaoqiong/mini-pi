import test from "node:test";
import assert from "node:assert/strict";

import {
  runSession,
  type RunStream
} from "../src/lib/run-session";
import type { UIEvent } from "../src/lib/types";

test("runSession dispatches run_start before invoking the stream", async () => {
  const events: UIEvent[] = [];
  const controller = new AbortController();

  const stream: RunStream = async function* (runId) {
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "run_start");

    yield {
      type: "run_end",
      runId,
      status: "completed"
    };
  };

  await runSession({
    runId: "run-1",
    prompt: "Hello",
    signal: controller.signal,
    stream,
    dispatch: event => events.push(event)
  });

  assert.deepEqual(
    events.map(event => event.type),
    ["run_start", "run_end"]
  );

  assert.equal(
    events[0].type === "run_start"
      ? events[0].prompt
      : undefined,
    "Hello"
  );
});

test("runSession surfaces a failure before the first stream event", async () => {
  const events: UIEvent[] = [];
  const controller = new AbortController();

  const stream: RunStream = async function* () {
    throw new Error("Network unavailable");
  };

  await runSession({
    runId: "run-1",
    prompt: "Hello",
    signal: controller.signal,
    stream,
    dispatch: event => events.push(event)
  });

  assert.deepEqual(
    events.map(event => event.type),
    ["run_start", "run_end"]
  );

  const terminal = events[1];

  assert.equal(terminal.type, "run_end");
  assert.equal(
    terminal.type === "run_end"
      ? terminal.status
      : undefined,
    "failed"
  );
  assert.equal(
    terminal.type === "run_end"
      ? terminal.error
      : undefined,
    "Network unavailable"
  );
});

test("runSession fails when the stream ends without a terminal event", async () => {
  const events: UIEvent[] = [];
  const controller = new AbortController();

  const stream: RunStream = async function* () {
    return;
  };

  await runSession({
    runId: "run-1",
    prompt: "Hello",
    signal: controller.signal,
    stream,
    dispatch: event => events.push(event)
  });

  const terminal = events.at(-1);

  assert.equal(terminal?.type, "run_end");
  assert.equal(
    terminal?.type === "run_end"
      ? terminal.status
      : undefined,
    "failed"
  );
  assert.equal(
    terminal?.type === "run_end"
      ? terminal.error
      : undefined,
    "The stream ended without a terminal event."
  );
});

test("runSession maps an aborted stream to aborted", async () => {
  const events: UIEvent[] = [];
  const controller = new AbortController();

  const stream: RunStream = async function* () {
    controller.abort();
    throw new DOMException("Aborted", "AbortError");
  };

  await runSession({
    runId: "run-1",
    prompt: "Hello",
    signal: controller.signal,
    stream,
    dispatch: event => events.push(event)
  });

  const terminal = events.at(-1);

  assert.equal(terminal?.type, "run_end");
  assert.equal(
    terminal?.type === "run_end"
      ? terminal.status
      : undefined,
    "aborted"
  );
  assert.equal(
    terminal?.type === "run_end"
      ? terminal.error
      : undefined,
    undefined
  );
});
