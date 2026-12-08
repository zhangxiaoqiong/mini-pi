
import test from "node:test";
import assert from "node:assert/strict";

import {
  setTimeout as sleep
} from "node:timers/promises";

import { Agent } from "../src/agent/agent.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

test("Agent aborts an active model request", async () => {
  const provider: ModelProvider = {
    model: "mock-abort",

    async complete() {
      throw new Error("Not used");
    },

    async *stream(_messages, _tools, signal) {
      await sleep(10000, undefined, { signal });

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  };

  const agent = new Agent(provider);

  const checkpoint = agent.getMessages();

  const running = agent.run("Long task");

  const rejected = assert.rejects(
    running,
    { name: "AbortError" }
  );

  assert.equal(agent.abort(), true);

  await rejected;

  assert.equal(agent.status, "aborted");
  assert.equal(agent.isRunning, false);

  assert.deepEqual(
    agent.getMessages(),
    checkpoint
  );
});

test("Agent applies steering at turn boundary", async () => {
  let turns = 0;

  let release!: () => void;

  const pending = new Promise<void>(resolve => {
    release = resolve;
  });

  const provider: ModelProvider = {
    model: "mock-steering",

    async complete() {
      throw new Error("Not used");
    },

    async *stream(messages) {
      turns++;

      if (turns === 1) {
        await pending;

        yield {
          type: "text_delta",
          text: "Original answer"
        };
      } else {
        assert.equal(
          messages.at(-1)?.content,
          "Only analyze the code"
        );

        yield {
          type: "text_delta",
          text: "Analysis only"
        };
      }
    }
  };

  const agent = new Agent(provider);

  const running = agent.run("Modify the code");

  try {
    agent.steer("Only analyze the code");
  } finally {
    release();
  }

  const result = await running;

  assert.equal(turns, 2);
  assert.equal(result.content, "Analysis only");
  assert.equal(agent.status, "completed");
});

test("Agent can run again after abort", async () => {
  let calls = 0;

  const provider: ModelProvider = {
    model: "mock-recovery",

    async complete() {
      throw new Error("Not used");
    },

    async *stream(_messages, _tools, signal) {
      calls++;

      if (calls === 1) {
        await sleep(10000, undefined, { signal });
      }

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  };

  const agent = new Agent(provider);

  const first = agent.run("First task");

  const rejected = assert.rejects(first);

  agent.abort();

  await rejected;

  const result = await agent.run("Second task");

  assert.equal(result.content, "Done");
  assert.equal(agent.status, "completed");
});
