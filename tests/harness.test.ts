
import test from "node:test";
import assert from "node:assert/strict";

import path from "node:path";
import { tmpdir } from "node:os";

import {
  mkdtemp,
  writeFile,
  rm
} from "node:fs/promises";

import type {
  ModelProvider
} from "../src/ai/provider.js";

import {
  AgentHarness
} from "../src/harness/harness.js";

import {
  createHarnessConfig
} from "../src/harness/config.js";

import {
  ResourceLoader
} from "../src/harness/resource-loader.js";

const provider: ModelProvider = {
  model: "mock-harness",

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

async function withProject(
  fn: (root: string) => Promise<void>
) {
  const root = await mkdtemp(
    path.join(tmpdir(), "mini-pi-harness-")
  );

  try {
    await fn(root);

  } finally {
    await rm(root, {
      recursive: true,
      force: true
    });
  }
}

test("Resource loader handles missing AGENTS.md", async () => {
  await withProject(async root => {
    const loader = new ResourceLoader(root);

    assert.deepEqual(
      await loader.load(),
      []
    );
  });
});

test("Harness injects project instructions", async () => {
  await withProject(async root => {
    await writeFile(
      path.join(root, "AGENTS.md"),
      "Always use strict TypeScript."
    );

    const inspectingProvider: ModelProvider = {
      ...provider,

      async *stream(messages) {
        assert.equal(
          messages[0].role,
          "system"
        );

        assert.ok(
          messages[0].content.includes(
            "Always use strict TypeScript."
          )
        );

        yield {
          type: "text_delta",
          text: "Done"
        };
      }
    };

    const harness = new AgentHarness(
      inspectingProvider,
      createHarnessConfig(root)
    );

    await harness.newSession();

    const result = await harness.run("Hello");

    assert.equal(result.content, "Done");

    harness.dispose();
  });
});

test("Harness persists and resumes sessions", async () => {
  await withProject(async root => {
    const config = createHarnessConfig(root);

    const first = new AgentHarness(
      provider,
      config
    );

    const id = await first.newSession();

    await first.run("Remember Mini Pi");

    first.dispose();

    const second = new AgentHarness(
      {
        ...provider,

        async *stream(messages) {
          assert.ok(
            messages.some(
              m => m.content === "Remember Mini Pi"
            )
          );

          yield {
            type: "text_delta",
            text: "Remembered"
          };
        }
      },
      config
    );

    await second.resume(id);

    assert.equal(second.sessionId, id);

    const result = await second.run(
      "What did I ask you to remember?"
    );

    assert.equal(result.content, "Remembered");

    second.dispose();
  });
});

test("Harness subscriptions survive session switches", async () => {
  await withProject(async root => {
    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root)
    );

    const sessionIds = new Set<string>();

    const unsubscribe = harness.subscribe(event => {
      if (event.type === "agent_start") {
        sessionIds.add(event.sessionId);
      }
    });

    const first = await harness.newSession();
    await harness.run("Task A");

    const second = await harness.newSession();
    await harness.run("Task B");

    assert.notEqual(first, second);

    assert.deepEqual(
      [...sessionIds],
      [first, second]
    );

    unsubscribe();
    harness.dispose();
  });
});

test("Harness rejects switching during active run", async () => {
  await withProject(async root => {
    let release!: () => void;

    const pending = new Promise<void>(
      resolve => {
        release = resolve;
      }
    );

    const harness = new AgentHarness(
      {
        ...provider,

        async *stream() {
          await pending;

          yield {
            type: "text_delta",
            text: "Done"
          };
        }
      },
      createHarnessConfig(root)
    );

    const id = await harness.newSession();

    const running = harness.run("Long task");

    try {
      await assert.rejects(
        () => harness.newSession(),
        /Harness is busy/
      );

    } finally {
      release();
      await running;
    }

    assert.equal(harness.sessionId, id);

    harness.dispose();
  });
});

test("Harness rejects runs after disposal", async () => {
  await withProject(async root => {
    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root)
    );

    await harness.newSession();

    harness.dispose();

    await assert.rejects(
      () => harness.run("Hello"),
      /Harness is disposed/
    );
  });
});
