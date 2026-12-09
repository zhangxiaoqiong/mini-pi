
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { tmpdir } from "node:os";

import {
  mkdtemp,
  rm,
  appendFile,
  readFile
} from "node:fs/promises";

import {
  ArtifactStore,
  ToolResultOffloader
} from "../src/context/offload.js";

import {
  ContextCompactor
} from "../src/context/compaction.js";

import {
  ContextBuilder
} from "../src/context/builder.js";

import {
  SessionStore
} from "../src/session/store.js";

import type {
  Message
} from "../src/ai/types.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

async function withTemp(
  fn: (dir: string) => Promise<void>
) {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-")
  );

  try {
    await fn(dir);

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

const summaryProvider: ModelProvider = {
  model: "mock-compaction",

  async complete() {
    throw new Error("Not used");
  },

  async *stream() {
    yield {
      type: "text_delta",
      text: "Earlier analysis completed."
    };
  }
};

function createCompactor(dir: string) {
  const builder = new ContextBuilder({
    contextWindow: 1000,
    reservedOutputTokens: 100,
    safetyMargin: 100
  });

  return new ContextCompactor(
    builder,
    summaryProvider,
    new ToolResultOffloader(
      new ArtifactStore(dir)
    )
  );
}

// A large assistant message that forces the
// mandatory context beyond the 800-token budget.
const bigAssistant: Message = {
  role: "assistant",
  content: "Analysis ".repeat(300)
};

const recentGroup: Message[] = [
  {
    role: "assistant",
    content: "",
    toolCalls: [{
      id: "call_recent",
      name: "read",
      arguments: { path: "a.py" }
    }]
  },

  {
    role: "tool",
    toolCallId: "call_recent",
    content: "print('hello')"
  }
];

test("Artifacts deduplicate identical content", async () => {
  await withTemp(async dir => {
    const store = new ArtifactStore(dir);

    const a = await store.save("Hello Mini Pi");
    const b = await store.save("Hello Mini Pi");

    assert.equal(a, b);

    assert.equal(
      await store.read(a),
      "Hello Mini Pi"
    );
  });
});

test("Offload preserves tool call ID", async () => {
  await withTemp(async dir => {
    const store = new ArtifactStore(dir);

    const offloader = new ToolResultOffloader(
      store,
      2048
    );

    const content = "LOG\n".repeat(2000);

    const messages: Message[] = [
      {
        role: "tool",
        toolCallId: "call_1",
        content
      }
    ];

    const result = await offloader.transform(
      messages
    );

    const transformed = result[0];

    assert.equal(transformed.role, "tool");

    if (transformed.role !== "tool") {
      throw new Error("Unexpected message");
    }

    assert.equal(
      transformed.toolCallId,
      "call_1"
    );

    assert.ok(
      transformed.content.length <
      content.length
    );

    // Original message is unchanged.
    assert.equal(messages[0].content, content);

    const id = await store.save(content);

    assert.ok(transformed.content.includes(id));

    assert.equal(await store.read(id), content);
  });
});

test("Artifacts are isolated by store", async () => {
  await withTemp(async dir => {
    const a = new ArtifactStore(
      path.join(dir, "A")
    );

    const b = new ArtifactStore(
      path.join(dir, "B")
    );

    const id = await a.save("Private session A");

    await assert.rejects(
      () => b.read(id)
    );
  });
});

test("Compaction preserves recent tool group", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const messages: Message[] = [
      { role: "system", content: "System" },
      { role: "user", content: "Analyze code" },
      bigAssistant,
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 1
    );

    assert.equal(result.compacted, true);

    assert.deepEqual(
      result.messages.slice(-2),
      messages.slice(-2)
    );

    assert.ok(
      result.messages.some(
        m =>
          m.role === "user" &&
          m.content.includes("Analyze code")
      )
    );
  });
});

test("Recover incomplete JSONL tail", async () => {
  await withTemp(async dir => {
    const store = new SessionStore(dir);

    const session = await store.create("System");

    const id = session.header.sessionId;

    await store.appendRun(id, 1, [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi" }
    ]);

    const file = path.join(dir, `${id}.jsonl`);

    await appendFile(
      file,
      '{"type":"run"'
    );

    const original = await readFile(file);

    const recovery = await store.recover(id);

    assert.equal(recovery.recovered, true);
    assert.ok(recovery.backupPath);

    assert.deepEqual(
      await readFile(recovery.backupPath),
      original
    );

    const restored = await store.load(id);

    assert.equal(restored.runs.length, 1);
    assert.equal(restored.messages.length, 3);
  });
});

test("Compaction preserves role sequence", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const messages: Message[] = [
      { role: "system", content: "System" },
      { role: "user", content: "Analyze code" },
      bigAssistant,
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 1
    );

    assert.equal(result.compacted, true);

    for (let i = 1; i < result.messages.length; i++) {
      const prev = result.messages[i - 1];
      const curr = result.messages[i];

      assert.ok(
        !(prev.role === "assistant" &&
          curr.role === "assistant"),
        "Adjacent assistant messages at " + i
      );

      assert.ok(
        !(prev.role === "user" &&
          curr.role === "user"),
        "Adjacent user messages at " + i
      );
    }
  });
});

test("Compaction preserves steering instructions", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const messages: Message[] = [
      { role: "system", content: "System" },
      { role: "user", content: "Modify the code" },
      bigAssistant,
      { role: "user", content: "Only analyze" },
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 1
    );

    assert.equal(result.compacted, true);

    const compacted = result.messages.find(
      m =>
        m.role === "user" &&
        m.content.includes(
          "[Original user instructions]"
        )
    );

    assert.ok(compacted);

    assert.ok(
      compacted.content.includes("Modify the code")
    );

    assert.ok(
      compacted.content.includes("Only analyze")
    );

    // Original order is preserved.
    assert.ok(
      compacted.content.indexOf("Modify the code") <
      compacted.content.indexOf("Only analyze")
    );
  });
});

test("Compaction restores recent history", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const messages: Message[] = [
      { role: "system", content: "System" },

      { role: "user", content: "Old task" },
      { role: "assistant", content: "Old answer" },

      { role: "user", content: "Analyze code" },
      bigAssistant,
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 3
    );

    assert.equal(result.compacted, true);

    // Previous runs are refilled when budget allows.
    assert.ok(
      result.messages.some(
        m => m.content === "Old task"
      )
    );

    assert.ok(
      result.messages.some(
        m => m.content === "Old answer"
      )
    );

    // Refilled history precedes the compacted run.
    const oldIndex = result.messages.findIndex(
      m => m.content === "Old task"
    );

    const currentIndex = result.messages.findIndex(
      m =>
        m.role === "user" &&
        m.content.includes(
          "[Original user instructions]"
        )
    );

    assert.ok(oldIndex < currentIndex);
  });
});

test("Compaction respects token budget", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const oldGroup = (task: string): Message[] => [
      {
        role: "user",
        content: task + " " + "x".repeat(250)
      },
      {
        role: "assistant",
        content: "Old answer " + "y".repeat(250)
      }
    ];

    const messages: Message[] = [
      { role: "system", content: "System" },

      ...oldGroup("Old task 1"),
      ...oldGroup("Old task 2"),

      { role: "user", content: "Analyze code" },
      bigAssistant,
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 5
    );

    assert.equal(result.compacted, true);

    assert.ok(
      result.stats.estimatedInputTokens <=
      result.stats.inputBudget
    );

    // Only the newest old group fits the budget.
    assert.ok(
      result.messages.some(
        m => m.content.includes("Old task 2")
      )
    );

    assert.ok(
      !result.messages.some(
        m => m.content.includes("Old task 1")
      )
    );

    assert.equal(result.stats.droppedMessages, 2);
  });
});

test("Compaction preserves tool call integrity", async () => {
  await withTemp(async dir => {
    const compactor = createCompactor(dir);

    const messages: Message[] = [
      { role: "system", content: "System" },

      { role: "user", content: "Old task" },
      { role: "assistant", content: "Old answer" },

      { role: "user", content: "Analyze code" },
      bigAssistant,
      ...recentGroup
    ];

    const result = await compactor.build(
      messages, [], 3
    );

    assert.equal(result.compacted, true);

    const callIds = new Set<string>();
    const resultIds = new Set<string>();

    for (const m of result.messages) {
      if (m.role === "assistant") {
        for (const call of m.toolCalls ?? []) {
          callIds.add(call.id);
        }
      }

      if (m.role === "tool") {
        resultIds.add(m.toolCallId);
      }
    }

    // Every tool call has a result and vice versa.
    assert.deepEqual(resultIds, callIds);

    // Results appear after their tool calls.
    for (const [i, m] of result.messages.entries()) {
      if (m.role !== "tool") {
        continue;
      }

      const hasCallBefore = result.messages
        .slice(0, i)
        .some(
          prev =>
            prev.role === "assistant" &&
            prev.toolCalls?.some(
              call => call.id === m.toolCallId
            )
        );

      assert.ok(hasCallBefore);
    }
  });
});
