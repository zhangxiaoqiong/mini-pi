
import test from "node:test";
import assert from "node:assert/strict";

import { Agent } from "../src/agent/agent.js";

import {
  MaxTurnsExceededError,
  AgentBusyError
} from "../src/agent/errors.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

import { multiplyTool } from "../src/tools/multiply.js";

function createProvider(
  stream: ModelProvider["stream"]
): ModelProvider {
  return {
    model: "mock-loop-model",

    async complete() {
      throw new Error("Not used");
    },

    stream
  };
}

test("Agent executes multiple tool turns", async () => {
  let turns = 0;

  const provider = createProvider(
    async function* (messages) {
      turns++;

      if (turns === 1) {
        yield {
          type: "tool_call",
          call: {
            id: "call_1",
            name: "multiply",
            arguments: { a: 128, b: 256 }
          }
        };

      } else if (turns === 2) {
        assert.equal(
          messages.at(-1)?.content,
          '{"result":32768}'
        );

        yield {
          type: "tool_call",
          call: {
            id: "call_2",
            name: "multiply",
            arguments: { a: 32768, b: 3 }
          }
        };

      } else {
        assert.equal(
          messages.at(-1)?.content,
          '{"result":98304}'
        );

        yield {
          type: "text_delta",
          text: "Result: 98304"
        };
      }
    }
  );

  const agent = new Agent(
    provider,
    [multiplyTool],
    { maxTurns: 5 }
  );

  const result = await agent.run("128 * 256 * 3");

  assert.equal(turns, 3);
  assert.equal(result.content, "Result: 98304");
  assert.equal(agent.isRunning, false);
});

test("Agent stops at maximum turns", async () => {
  let turns = 0;
  let toolExecutions = 0;

  const provider = createProvider(
    async function* () {
      turns++;

      yield {
        type: "tool_call",
        call: {
          id: `call_${turns}`,
          name: "multiply",
          arguments: { a: 2, b: 3 }
        }
      };
    }
  );

  const trackedTool = {
    ...multiplyTool,

    async execute(args: Record<string, unknown>) {
      toolExecutions++;

      return multiplyTool.execute(args);
    }
  };

  const agent = new Agent(
    provider,
    [trackedTool],
    { maxTurns: 3 }
  );

  const originalMessages = agent.getMessages();

  await assert.rejects(
    () => agent.run("Keep calculating"),
    MaxTurnsExceededError
  );

  assert.equal(turns, 3);
  assert.equal(toolExecutions, 2);
  assert.equal(agent.isRunning, false);

  assert.deepEqual(
    agent.getMessages(),
    originalMessages
  );
});

test("Agent rejects concurrent runs", async () => {
  let release!: () => void;

  const pending = new Promise<void>(resolve => {
    release = resolve;
  });

  const provider = createProvider(
    async function* () {
      await pending;

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  );

  const agent = new Agent(provider);

  const firstRun = agent.run("Task A");

  try {
    assert.equal(agent.isRunning, true);

    await assert.rejects(
      () => agent.run("Task B"),
      AgentBusyError
    );

  } finally {
    release();
    await firstRun;
  }

  assert.equal(agent.isRunning, false);
});

test("Agent recovers from tool errors", async () => {
  let turns = 0;

  const provider = createProvider(
    async function* (messages) {
      turns++;

      if (turns === 1) {
        yield {
          type: "tool_call",
          call: {
            id: "call_1",
            name: "multiply",
            arguments: { a: "2", b: 3 }
          }
        };

      } else if (turns === 2) {
        const result = messages.at(-1);

        assert.equal(result?.role, "tool");

        if (result?.role === "tool") {
          assert.equal(result.isError, true);
        }

        yield {
          type: "tool_call",
          call: {
            id: "call_2",
            name: "multiply",
            arguments: { a: 2, b: 3 }
          }
        };

      } else {
        assert.equal(
          messages.at(-1)?.content,
          '{"result":6}'
        );

        yield {
          type: "text_delta",
          text: "Result: 6"
        };
      }
    }
  );

  const agent = new Agent(
    provider,
    [multiplyTool]
  );

  const result = await agent.run("Calculate 2 * 3");

  assert.equal(turns, 3);
  assert.equal(result.content, "Result: 6");
});
