
import test from "node:test";
import assert from "node:assert/strict";

import {
  mkdtemp,
  rm,
  appendFile
} from "node:fs/promises";

import { tmpdir } from "node:os";
import path from "node:path";

import {
  SessionStore
} from "../src/session/store.js";

import { Agent } from "../src/agent/agent.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

import type {
  Message
} from "../src/ai/types.js";

async function withStore(
  fn: (
    store: SessionStore,
    dir: string
  ) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-session-")
  );

  try {
    await fn(new SessionStore(dir), dir);

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

test("Create and list sessions", async () => {
  await withStore(async store => {
    const session =
      await store.create("You are Mini Pi.");

    assert.deepEqual(
      await store.list(),
      [session.header.sessionId]
    );

    assert.equal(session.messages.length, 1);
  });
});

test("Persist and restore session history", async () => {
  await withStore(async (store, dir) => {
    const session =
      await store.create("System");

    const id = session.header.sessionId;

    const messages: Message[] = [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi" }
    ];

    await store.appendRun(
      id, 1, messages
    );

    // Simulate reopening the application.
    const reopened = new SessionStore(dir);
    const restored = await reopened.load(id);

    assert.equal(restored.runs.length, 1);

    assert.deepEqual(
      restored.messages,
      [
        { role: "system", content: "System" },
        ...messages
      ]
    );
  });
});

test("Restore agent with existing messages", async () => {
  await withStore(async store => {
    const session =
      await store.create("System");

    const id = session.header.sessionId;

    await store.appendRun(id, 1, [
      { role: "user", content: "Remember 32768" },
      { role: "assistant", content: "Remembered" }
    ]);

    const restored = await store.load(id);

    const provider: ModelProvider = {
      model: "mock-session",

      async complete() {
        throw new Error("Not used");
      },

      async *stream(messages) {
        assert.ok(
          messages.some(
            m => m.content === "Remember 32768"
          )
        );

        yield {
          type: "text_delta",
          text: "32768"
        };
      }
    };

    const agent = new Agent(provider, [], {
      sessionId: id,
      initialMessages: restored.messages
    });

    const result = await agent.run(
      "What is the number?"
    );

    assert.equal(agent.sessionId, id);
    assert.equal(result.content, "32768");
  });
});

test("Reject inconsistent message index", async () => {
  await withStore(async store => {
    const session =
      await store.create("System");

    await assert.rejects(
      () => store.appendRun(
        session.header.sessionId,
        99,
        [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "Hi" }
        ]
      ),
      /index mismatch/
    );
  });
});

test("Reject unfinished tool calls", async () => {
  await withStore(async store => {
    const session =
      await store.create("System");

    await assert.rejects(
      () => store.appendRun(
        session.header.sessionId,
        1,
        [
          { role: "user", content: "Read file" },
          {
            role: "assistant",
            content: "",
            toolCalls: [{
              id: "call_1",
              name: "read",
              arguments: { path: "hello.py" }
            }]
          }
        ]
      ),
      /Unfinished tool calls/
    );
  });
});

test("Reject incomplete JSONL record", async () => {
  await withStore(async (store, dir) => {
    const session =
      await store.create("System");

    const id = session.header.sessionId;

    await appendFile(
      path.join(dir, `${id}.jsonl`),
      '{"type":"run"'
    );

    await assert.rejects(
      () => store.load(id),
      /incomplete record/
    );
  });
});
