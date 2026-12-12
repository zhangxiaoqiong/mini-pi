import test from "node:test";
import assert from "node:assert/strict";
import type { AgentEvent, AgentHarness } from "../../dist/web-api.js";
import { chat } from "../src/server/chat";
import { RunManager } from "../src/server/run-manager";
import { parseEvents } from "../src/lib/agent-client";
import { chatReducer, initialChatState } from "../src/lib/reducer";

function request(id = "client") {
  return new Request("http://127.0.0.1/api/chat", {
    method: "POST",
    headers: { host: "127.0.0.1", origin: "http://127.0.0.1", "content-type": "application/json" },
    body: JSON.stringify({ requestId: id, prompt: "test" })
  });
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { open, wait };
}

class Fake {
  sessionId = "session";
  lastRunOutcome: AgentHarness["lastRunOutcome"];
  listener?: (e: AgentEvent) => void;
  aborted = false;
  disposed = false;
  started = gate();
  finish = gate();

  abort() { return this.aborted = true; }
  dispose() { this.disposed = true; }
  subscribe(fn: (e: AgentEvent) => void) {
    this.listener = fn;
    return () => { this.listener = undefined; };
  }

  async run() {
    const base = { sessionId: "session", runId: "backend", timestamp: 0 };
    this.listener?.({ ...base, type: "agent_start", prompt: "test" });
    this.listener?.({ ...base, type: "text_delta", runId: "other", text: "ignored" });
    this.listener?.({ ...base, type: "text_delta", text: "before" });
    const tool = { ...base, name: "multiply", toolCallId: "tool" };
    this.listener?.({ ...tool, type: "tool_start", arguments: {} });
    this.listener?.({ ...tool, type: "tool_end", content: "6", isError: false });
    this.listener?.({ ...base, type: "text_delta", text: "after" });
    this.listener?.({ ...base, type: "agent_end", durationMs: 1 });
    this.started.open();
    await this.finish.wait;
    if (this.lastRunOutcome) throw new Error("private failure details");
    return { role: "assistant" as const, content: "done" };
  }
}

test("retry initialization, reject re-entry and cancel while preparing", async () => {
  const init = gate();
  const fake = new Fake();
  let attempts = 0;
  const manager = new RunManager(async () => {
    if (++attempts === 1) throw new Error("private failure details");
    await init.wait;
    return fake;
  });
  const first = await (await chat(request(), manager)).text();
  assert.match(first, /INITIALIZATION_FAILED/);
  assert.doesNotMatch(first, /private/);
  const response = await chat(request(), manager);
  assert.equal((await chat(request(), manager)).status, 409);
  assert.equal(manager.abort("wrong"), false);
  assert.equal(manager.abort("client"), true);
  init.open();
  assert.match(await response.text(), /aborted/);
  assert.equal(fake.listener, undefined);
  assert.equal(attempts, 2);
});

for (const failed of [false, true]) {
  test("Stop after agent_end, persistence " + (failed ? "failed" : "completed"), async () => {
    const fake = new Fake();
    if (failed) fake.lastRunOutcome = "persistence_failed";
    let attempts = 0;
    const manager = new RunManager(async () => ++attempts === 1 ? fake : new Fake());
    const response = await chat(request(), manager);
    await fake.started.wait;
    assert.equal((await chat(request(), manager)).status, 409);
    assert.equal(await manager.reset(), false);
    assert.equal(manager.abort("client"), true);
    fake.finish.open();
    let state = chatReducer(initialChatState, { type: "run_start", prompt: "test", runId: "client" });
    for await (const e of parseEvents(response.body!, "client")) {
      if (e.type === "run_accepted") continue;
      if (e.type === "run_end" && failed) assert.equal(e.errorCode, "PERSISTENCE_FAILED");
      state = chatReducer(state, e);
    }
    assert.equal(state.status, failed ? "failed" : "completed");
    assert.deepEqual(state.messages[1].parts.map(p => p.type), ["text", "tool", "text"]);
    assert.equal(state.tools[0].result, "6");
    assert.equal(fake.listener, undefined);
    if (failed) assert.equal((await chat(request(), manager)).status, 503);
    const resetting = manager.reset();
    assert.equal(manager.reserve("busy"), "busy");
    assert.equal(await resetting, true);
    assert.equal(fake.disposed, true);
    assert.equal(typeof manager.reserve("next"), "object");
    assert.deepEqual(chatReducer(state, { type: "reset" }), initialChatState);
  });
}

test("disconnect holds reservation through real cleanup", async () => {
  const fake = new Fake();
  const manager = new RunManager(async () => fake);
  const response = await chat(request(), manager);
  await fake.started.wait;
  await response.body!.cancel();
  assert.equal(fake.aborted, true);
  assert.equal(manager.reserve("next"), "busy");
  fake.finish.open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fake.listener, undefined);
  assert.equal(typeof manager.reserve("next"), "object");
});

test("execution failure hides internal exceptions", async () => {
  const fake = new Fake();
  fake.lastRunOutcome = "failed";
  fake.finish.open();
  const response = await chat(request(), new RunManager(async () => fake));
  const body = await response.text();
  assert.match(body, /EXECUTION_FAILED/);
  assert.doesNotMatch(body, /private/);
});
