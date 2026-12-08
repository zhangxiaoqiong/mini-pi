
import test from "node:test";
import assert from "node:assert/strict";

import { ContextBuilder } from "../src/context/builder.js";

import {
  ContextOverflowError
} from "../src/context/budget.js";

import type {
  TokenEstimator
} from "../src/context/tokenizer.js";

import type {
  Message
} from "../src/ai/types.js";

const tokenizer: TokenEstimator = {
  countText: text => text.length,

  countMessage: () => 10,

  countTools: tools => tools.length * 5
};

function createBuilder(window = 100) {
  return new ContextBuilder(
    {
      contextWindow: window,
      reservedOutputTokens: 20,
      safetyMargin: 10
    },
    tokenizer
  );
}

test("Context preserves mandatory messages", () => {
  const builder = createBuilder();

  const messages: Message[] = [
    { role: "system", content: "System" },
    { role: "user", content: "Old task" },
    { role: "assistant", content: "Old answer" },
    { role: "user", content: "Current task" }
  ];

  const result = builder.build(
    messages, [], 3
  );

  assert.deepEqual(result.messages, messages);

  assert.equal(
    result.stats.estimatedInputTokens, 40
  );

  assert.equal(
    result.stats.droppedMessages, 0
  );
});

test("Context trims complete old groups", () => {
  const builder = createBuilder(70);

  const messages: Message[] = [
    { role: "system", content: "System" },
    { role: "user", content: "Old task" },
    { role: "assistant", content: "Old answer" },
    { role: "user", content: "Recent task" },
    { role: "assistant", content: "Recent answer" },
    { role: "user", content: "Current task" }
  ];

  const result = builder.build(
    messages, [], 5
  );

  assert.deepEqual(
    result.messages.map(m => m.content),
    [
      "System",
      "Recent task",
      "Recent answer",
      "Current task"
    ]
  );

  assert.equal(result.stats.droppedMessages, 2);

  // Original history remains unchanged.
  assert.equal(messages.length, 6);
});

test("Context does not split tool call groups", () => {
  const builder = createBuilder(70);

  const messages: Message[] = [
    { role: "system", content: "System" },

    { role: "user", content: "Read file" },

    {
      role: "assistant",
      content: "",
      toolCalls: [{
        id: "call_1",
        name: "read",
        arguments: { path: "hello.py" }
      }]
    },

    {
      role: "tool",
      toolCallId: "call_1",
      content: "File content"
    },

    {
      role: "assistant",
      content: "Analysis"
    },

    {
      role: "user",
      content: "Current task"
    }
  ];

  const result = builder.build(
    messages, [], 5
  );

  assert.deepEqual(
    result.messages.map(m => m.role),
    ["system", "user"]
  );

  assert.equal(result.stats.droppedMessages, 4);
});

test("Context protects current run with steering", () => {
  const builder = createBuilder(60);

  const messages: Message[] = [
    { role: "system", content: "System" },
    { role: "user", content: "Modify file" },
    { role: "assistant", content: "Plan" },
    { role: "user", content: "Only analyze" }
  ];

  assert.throws(
    () => builder.build(messages, [], 1),
    ContextOverflowError
  );
});

test("Context counts tool definitions", () => {
  const builder = createBuilder(70);

  const messages: Message[] = [
    { role: "system", content: "System" },
    { role: "user", content: "Old task" },
    { role: "assistant", content: "Old answer" },
    { role: "user", content: "Current task" }
  ];

  const result = builder.build(
    messages,
    [{
      name: "read",
      description: "Read a file",
      parameters: { type: "object" }
    }],
    3
  );

  assert.equal(result.stats.toolTokens, 5);
  assert.equal(result.stats.estimatedInputTokens, 25);
  assert.equal(result.stats.droppedMessages, 2);
});
