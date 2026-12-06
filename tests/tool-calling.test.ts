
import test from "node:test";
import assert from "node:assert/strict";

import {
  ToolCallAssembler
} from "../src/ai/tool-call-assembler.js";

import {
  multiplyTool
} from "../src/tools/multiply.js";

import { Agent } from "../src/agent/agent.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

test("Assemble fragmented tool call", () => {
  const assembler = new ToolCallAssembler();

  assembler.add({
    index: 0,
    id: "call_001",
    function: {
      name: "multiply",
      arguments: '{"a":128,'
    }
  });

  assembler.add({
    index: 0,
    function: {
      arguments: '"b":256}'
    }
  });

  assert.deepEqual(assembler.build(), [
    {
      id: "call_001",
      name: "multiply",
      arguments: { a: 128, b: 256 }
    }
  ]);
});

test("Multiply tool execution", async () => {
  const result = await multiplyTool.execute({
    a: 128,
    b: 256
  });

  assert.deepEqual(
    JSON.parse(result),
    { result: 32768 }
  );
});

test("Reject invalid tool arguments", async () => {
  await assert.rejects(
    () => multiplyTool.execute({
      a: "128",
      b: 256
    }),
    /Invalid multiply arguments/
  );
});

test("Reject incomplete tool arguments", () => {
  const assembler = new ToolCallAssembler();

  assembler.add({
    index: 0,
    id: "call_001",
    function: {
      name: "multiply",
      arguments: '{"a":'
    }
  });

  assert.throws(() => assembler.build());
});

test("Agent executes tool and returns result", async () => {
  let calls = 0;

  const provider: ModelProvider = {
    model: "mock-tool-model",

    async complete() {
      throw new Error("Not used in this test");
    },

    async *stream(messages, tools) {
      calls++;

      if (calls === 1) {
        assert.equal(tools?.[0]?.name, "multiply");

        yield {
          type: "tool_call",
          call: {
            id: "call_001",
            name: "multiply",
            arguments: { a: 128, b: 256 }
          }
        };
      } else {
        assert.equal(tools?.[0]?.name, "multiply");

        assert.deepEqual(messages.at(-1), {
          role: "tool",
          toolCallId: "call_001",
          content: '{"result":32768}',
          isError: false
        });

        yield {
          type: "text_delta",
          text: "Result: 32768"
        };
      }
    }
  };

  const agent = new Agent(provider, [multiplyTool]);

  const result = await agent.run("128 * 256");

  assert.equal(calls, 2);
  assert.equal(result.content, "Result: 32768");

  assert.deepEqual(
    agent.getMessages().map(m => m.role),
    ["system", "user", "assistant", "tool", "assistant"]
  );
});
