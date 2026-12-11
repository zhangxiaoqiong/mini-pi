import test from "node:test";
import assert from "node:assert/strict";

import {
  chatReducer,
  initialChatState
} from "../src/lib/reducer";
import type {
  ChatMessage,
  ChatState,
  UIEvent
} from "../src/lib/types";

const RUN_ID = "run-1";

function start(
  runId = RUN_ID,
  prompt = "Inspect the runtime"
): ChatState {
  return chatReducer(initialChatState, {
    type: "run_start",
    runId,
    prompt
  });
}

function dispatch(
  state: ChatState,
  event: UIEvent
): ChatState {
  return chatReducer(state, event);
}

function assistant(
  state: ChatState,
  runId = RUN_ID
): ChatMessage {
  const message = state.messages.find(
    candidate =>
      candidate.runId === runId &&
      candidate.role === "assistant"
  );

  assert.ok(message);
  return message;
}

test("run_start creates a user message and an empty assistant message", () => {
  const state = start();

  assert.equal(state.status, "running");
  assert.equal(state.runId, RUN_ID);
  assert.equal(state.messages.length, 2);

  const [user, reply] = state.messages;

  assert.equal(user.role, "user");
  assert.equal(user.parts.length, 1);
  assert.deepEqual(user.parts[0], {
    type: "text",
    id: `user-text-${RUN_ID}`,
    content: "Inspect the runtime"
  });

  assert.equal(reply.role, "assistant");
  assert.deepEqual(reply.parts, []);
});

test("consecutive text deltas append to one text part", () => {
  let state = start();

  state = dispatch(state, {
    type: "text_delta",
    runId: RUN_ID,
    text: "Hello "
  });

  state = dispatch(state, {
    type: "text_delta",
    runId: RUN_ID,
    text: "world"
  });

  const reply = assistant(state);

  assert.equal(reply.parts.length, 1);
  assert.equal(reply.parts[0].type, "text");
  assert.equal(
    reply.parts[0].type === "text"
      ? reply.parts[0].content
      : "",
    "Hello world"
  );
});

test("tool_start creates a running tool and a tool part", () => {
  let state = start();

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: { path: "src/agent/agent.ts" }
  });

  assert.equal(state.tools.length, 1);

  const [tool] = state.tools;

  assert.equal(tool.id, `${RUN_ID}:call-1`);
  assert.equal(tool.name, "read_file");
  assert.equal(tool.status, "running");
  assert.deepEqual(tool.arguments, {
    path: "src/agent/agent.ts"
  });

  const parts = assistant(state).parts;

  assert.equal(parts.length, 1);
  assert.deepEqual(parts[0], {
    type: "tool",
    id: `tool-part-${RUN_ID}-call-1`,
    toolCallId: "call-1"
  });
});

test("tool_end marks a successful tool", () => {
  let state = start();

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: { path: "a.ts" }
  });

  state = dispatch(state, {
    type: "tool_end",
    runId: RUN_ID,
    toolCallId: "call-1",
    result: "read complete"
  });

  assert.equal(state.tools[0].status, "success");
  assert.equal(state.tools[0].result, "read complete");
});

test("tool_end marks a failed tool", () => {
  let state = start();

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: { path: "a.ts" }
  });

  state = dispatch(state, {
    type: "tool_end",
    runId: RUN_ID,
    toolCallId: "call-1",
    result: "permission denied",
    isError: true
  });

  assert.equal(state.tools[0].status, "error");
  assert.equal(state.tools[0].result, "permission denied");
});

test("duplicate tool_start does not duplicate the tool or part", () => {
  let state = start();

  const event: UIEvent = {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: { path: "a.ts" }
  };

  state = dispatch(state, event);
  const first = state;

  state = dispatch(state, event);

  assert.equal(state, first);
  assert.equal(state.tools.length, 1);
  assert.equal(assistant(state).parts.length, 1);
});

test("run_end completes the run and preserves messages", () => {
  let state = start();

  state = dispatch(state, {
    type: "text_delta",
    runId: RUN_ID,
    text: "Done"
  });

  state = dispatch(state, {
    type: "run_end",
    runId: RUN_ID,
    status: "completed"
  });

  assert.equal(state.status, "completed");
  assert.equal(state.error, null);
  assert.equal(state.messages.length, 2);
  assert.equal(assistant(state).parts.length, 1);
});

test("multiple runs keep message and tool history", () => {
  let state = start("run-1", "First request");

  state = dispatch(state, {
    type: "text_delta",
    runId: "run-1",
    text: "First reply"
  });

  state = dispatch(state, {
    type: "tool_start",
    runId: "run-1",
    toolCallId: "call-1",
    name: "read_file",
    arguments: {}
  });

  state = dispatch(state, {
    type: "tool_end",
    runId: "run-1",
    toolCallId: "call-1",
    result: "ok"
  });

  state = dispatch(state, {
    type: "run_end",
    runId: "run-1",
    status: "completed"
  });

  state = dispatch(state, {
    type: "run_start",
    runId: "run-2",
    prompt: "Second request"
  });

  state = dispatch(state, {
    type: "text_delta",
    runId: "run-2",
    text: "Second reply"
  });

  assert.equal(state.messages.length, 4);
  assert.equal(state.tools.length, 1);
  assert.equal(state.runId, "run-2");
  assert.equal(state.status, "running");

  assert.equal(assistant(state, "run-1").parts.length, 2);
  assert.equal(
    assistant(state, "run-2").parts[0].type,
    "text"
  );
});

test("a pre-stream failure is visible after local run_start", () => {
  let state = start();

  state = dispatch(state, {
    type: "run_end",
    runId: RUN_ID,
    status: "failed",
    error: "Network unavailable"
  });

  assert.equal(state.status, "failed");
  assert.equal(state.error, "Network unavailable");
  assert.equal(state.messages.length, 2);
});

test("late tool_end after run_end is ignored", () => {
  let state = start();

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: {}
  });

  state = dispatch(state, {
    type: "run_end",
    runId: RUN_ID,
    status: "completed"
  });

  assert.equal(state.tools[0].status, "error");
  assert.equal(
    state.tools[0].result,
    "Run ended before tool completed"
  );

  state = dispatch(state, {
    type: "tool_end",
    runId: RUN_ID,
    toolCallId: "call-1",
    result: "late result"
  });

  assert.equal(state.tools[0].status, "error");
  assert.equal(
    state.tools[0].result,
    "Run ended before tool completed"
  );
});

test("run_end marks unfinished tools as cancelled when aborted", () => {
  let state = start();

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: {}
  });

  state = dispatch(state, {
    type: "run_end",
    runId: RUN_ID,
    status: "aborted"
  });

  assert.equal(state.status, "aborted");
  assert.equal(state.error, null);
  assert.equal(state.tools[0].status, "cancelled");
  assert.equal(state.tools[0].result, "Cancelled");
});

test("text and tool parts preserve event order", () => {
  let state = start();

  state = dispatch(state, {
    type: "text_delta",
    runId: RUN_ID,
    text: "First"
  });

  state = dispatch(state, {
    type: "tool_start",
    runId: RUN_ID,
    toolCallId: "call-1",
    name: "read_file",
    arguments: {}
  });

  state = dispatch(state, {
    type: "tool_end",
    runId: RUN_ID,
    toolCallId: "call-1",
    result: "ok"
  });

  state = dispatch(state, {
    type: "text_delta",
    runId: RUN_ID,
    text: "Second"
  });

  const parts = assistant(state).parts;

  assert.deepEqual(
    parts.map(part => part.type),
    ["text", "tool", "text"]
  );

  assert.equal(
    parts[0].type === "text"
      ? parts[0].content
      : "",
    "First"
  );

  assert.equal(
    parts[2].type === "text"
      ? parts[2].content
      : "",
    "Second"
  );
});

test("events from a non-active run are ignored", () => {
  let state = start("run-1");

  const before = state;

  state = dispatch(state, {
    type: "text_delta",
    runId: "run-2",
    text: "foreign"
  });

  state = dispatch(state, {
    type: "tool_start",
    runId: "run-2",
    toolCallId: "call-1",
    name: "read_file",
    arguments: {}
  });

  state = dispatch(state, {
    type: "run_end",
    runId: "run-2",
    status: "completed"
  });

  assert.equal(state, before);
  assert.equal(state.status, "running");
  assert.equal(state.runId, "run-1");
  assert.equal(state.tools.length, 0);
});
