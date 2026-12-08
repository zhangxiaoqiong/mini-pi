
import test from "node:test";
import assert from "node:assert/strict";

import { AgentState } from "../src/agent/state.js";
import { Agent } from "../src/agent/agent.js";
import { SessionManager } from "../src/agent/session.js";

import type { ModelProvider } from "../src/ai/provider.js";
import type { AgentEvent } from "../src/agent/events.js";

const provider: ModelProvider = {
  model: "mock-state-model",

  async complete() {
    throw new Error("Not used");
  },

  async *stream() {
    yield {
      type: "text_delta",
      text: "Done"
    };
  }
};

test("State machine supports valid transitions", () => {
  const state = new AgentState();

  state.transition("thinking");
  state.transition("executing");
  state.transition("thinking");
  state.transition("completed");

  assert.equal(state.status, "completed");
  assert.equal(state.isRunning, false);
});

test("State machine rejects invalid transitions", () => {
  const state = new AgentState();

  assert.throws(
    () => state.transition("executing"),
    /Invalid transition/
  );
});

test("Agent events share a run ID", async () => {
  const agent = new Agent(provider);
  const events: AgentEvent[] = [];

  agent.events.subscribe(event => {
    events.push(event);
  });

  await agent.run("Hello");

  const runIds = new Set(
    events.map(event => event.runId)
  );

  assert.equal(runIds.size, 1);
  assert.ok(events[0]?.runId);
  assert.equal(agent.status, "completed");

  assert.ok(
    events.every(event =>
      event.sessionId === agent.sessionId
    )
  );
});

test("Sessions isolate message history", async () => {
  const manager = new SessionManager(
    () => new Agent(provider)
  );

  const a = manager.create();
  const b = manager.create();

  await Promise.all([
    a.run("Task A"),
    b.run("Task B")
  ]);

  assert.notEqual(a.sessionId, b.sessionId);

  assert.equal(
    a.getMessages()[1]?.content,
    "Task A"
  );

  assert.equal(
    b.getMessages()[1]?.content,
    "Task B"
  );
});
