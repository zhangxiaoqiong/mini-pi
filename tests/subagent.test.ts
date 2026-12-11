
import test from "node:test";
import assert from "node:assert/strict";

import path from "node:path";

import {
  mkdtemp,
  rm
} from "node:fs/promises";

import { tmpdir } from "node:os";

import {
  setTimeout as sleep
} from "node:timers/promises";

import type {
  ModelProvider
} from "../src/ai/provider.js";

import { AgentHarness } from "../src/harness/harness.js";

import {
  createHarnessConfig
} from "../src/harness/config.js";

import {
  SubagentRunner
} from "../src/subagent/runner.js";

import {
  createDelegationExtension
} from "../src/extensions/delegation.js";

import {
  ExtensionManager
} from "../src/extensions/manager.js";

import {
  PermissionEngine
} from "../src/security/permissions.js";

import type {
  PermissionDecision,
  PermissionAuditLogger
} from "../src/security/permissions.js";

import {
  ToolRegistry
} from "../src/tools/registry.js";

import {
  ArtifactStore,
  ToolResultOffloader
} from "../src/context/offload.js";

import {
  createArtifactTool
} from "../src/tools/artifact.js";

const silentAudit: PermissionAuditLogger = () => {};

const mockProvider: ModelProvider = {
  model: "mock-subagent",

  async complete() {
    throw new Error("Not used");
  },

  async *stream() {
    yield {
      type: "text_delta",
      text: "Analysis completed."
    };
  }
};

function delegationRegistry(
  provider: ModelProvider,
  rules: Record<string, PermissionDecision> = {
    delegate_tasks: "allow"
  }
): ToolRegistry {
  const permissions = new PermissionEngine(
    rules,
    undefined,
    silentAudit
  );

  const extension =
    createDelegationExtension(provider);

  const manager = new ExtensionManager([
    permissions.asExtension(),
    extension
  ]);

  return new ToolRegistry(
    manager.getTools().map(tool =>
      manager.wrapTool(tool, "test-session")
    )
  );
}

async function withTemp(
  fn: (root: string) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(
    path.join(tmpdir(), "mini-pi-subagent-")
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

test("Subagents have isolated context and no tools", async () => {
  const seen: string[][] = [];

  const runner = new SubagentRunner({
    ...mockProvider,

    async *stream(messages, tools) {
      assert.equal(tools?.length ?? 0, 0);

      seen.push(
        messages.map(message => message.content)
      );

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  });

  const signal =
    new AbortController().signal;

  await Promise.all([
    runner.execute({
      id: "A",
      prompt: "Unique-task-alpha",
      dependsOn: []
    }, new Map(), signal),

    runner.execute({
      id: "B",
      prompt: "Unique-task-beta",
      dependsOn: []
    }, new Map(), signal)
  ]);

  assert.equal(seen.length, 2);

  assert.equal(
    seen.filter(messages =>
      messages.some(message =>
        message.includes("Unique-task-alpha")
      )
    ).length,
    1
  );

  assert.ok(
    seen.every(messages =>
      !(
        messages.some(message =>
          message.includes("Unique-task-alpha")
        ) &&
        messages.some(message =>
          message.includes("Unique-task-beta")
        )
      )
    )
  );
});

test("Parent cancellation reaches child provider", async () => {
  const controller = new AbortController();

  let started!: () => void;

  const entered = new Promise<void>(resolve => {
    started = resolve;
  });

  const runner = new SubagentRunner({
    ...mockProvider,

    async *stream(_messages, _tools, signal) {
      started();

      assert.ok(signal);

      await sleep(
        10000,
        undefined,
        { signal }
      );

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  });

  const running = runner.execute({
    id: "A",
    prompt: "Long task",
    dependsOn: []
  }, new Map(), controller.signal);

  await entered;

  controller.abort();

  await assert.rejects(running, {
    name: "AbortError"
  });
});

test("Delegation executes authorized child tasks", async () => {
  const registry = delegationRegistry(mockProvider);

  const output = await registry.execute({
    id: "call_1",
    name: "delegate_tasks",

    arguments: {
      tasks: [
        {
          id: "A",
          prompt: "Analyze architecture",
          dependsOn: []
        },
        {
          id: "B",
          prompt: "Summarize findings",
          dependsOn: ["A"]
        }
      ]
    }
  });

  const parsed = JSON.parse(output);

  assert.equal(parsed.results.length, 2);

  assert.ok(
    parsed.results.every(
      (result: { status: string }) =>
        result.status === "completed"
    )
  );
});

test("Denied delegation never invokes child model", async () => {
  let modelCalls = 0;

  const provider: ModelProvider = {
    ...mockProvider,

    async *stream() {
      modelCalls++;

      yield {
        type: "text_delta",
        text: "Should not execute"
      };
    }
  };

  const registry = delegationRegistry(
    provider,
    { delegate_tasks: "deny" }
  );

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "delegate_tasks",

      arguments: {
        tasks: [{
          id: "A",
          prompt: "Analyze",
          dependsOn: []
        }]
      }
    }),
    /Permission denied/
  );

  assert.equal(modelCalls, 0);
});

test("Subagent output limit is enforced", async () => {
  const runner = new SubagentRunner({
    ...mockProvider,

    async *stream() {
      yield {
        type: "text_delta",
        text: "x".repeat(2049)
      };
    }
  });

  await assert.rejects(
    () => runner.execute({
      id: "A",
      prompt: "Produce a large answer",
      dependsOn: []
    }, new Map(), new AbortController().signal),
    /Subagent output exceeds size limit/
  );
});

test("Pre-aborted parent signal does not call the model", async () => {
  let modelCalls = 0;

  const runner = new SubagentRunner({
    ...mockProvider,

    async *stream() {
      modelCalls++;

      yield {
        type: "text_delta",
        text: "Should not execute"
      };
    }
  });

  const controller = new AbortController();

  controller.abort();

  await assert.rejects(
    () => runner.execute({
      id: "A",
      prompt: "Analyze",
      dependsOn: []
    }, new Map(), controller.signal),
    { name: "AbortError" }
  );

  assert.equal(modelCalls, 0);
});

test("Invalid delegation DAG is rejected before model calls", async () => {
  let modelCalls = 0;

  const provider: ModelProvider = {
    ...mockProvider,

    async *stream() {
      modelCalls++;

      yield {
        type: "text_delta",
        text: "Should not execute"
      };
    }
  };

  const registry = delegationRegistry(provider);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "delegate_tasks",

      arguments: {
        tasks: [
          {
            id: "A",
            prompt: "Task A",
            dependsOn: ["B"]
          },
          {
            id: "B",
            prompt: "Task B",
            dependsOn: ["A"]
          }
        ]
      }
    }),
    /Circular dependency/
  );

  assert.equal(modelCalls, 0);
});

test("Harness delegates through scheduler and subagents", async () => {
  await withTemp(async root => {
    let mainCalls = 0;
    let subagentCalls = 0;

    const subagentOutputs: string[] = [];

    const provider: ModelProvider = {
      model: "mock-orchestrator",

      async complete() {
        throw new Error("Not used");
      },

      async *stream(messages, tools) {
        const toolNames =
          (tools ?? []).map(tool => tool.name);

        if (toolNames.length === 0) {
          subagentCalls++;

          const user = [...messages]
            .reverse()
            .find(message =>
              message.role === "user"
            );

          const text = user?.content ?? "";

          const id = text.includes("Task A")
            ? "A"
            : text.includes("Task B")
              ? "B"
              : text.includes("Task C")
                ? "C"
                : "?";

          subagentOutputs.push(id);

          yield {
            type: "text_delta",
            text: `Result ${id}`
          };

          return;
        }

        assert.ok(
          toolNames.includes("delegate_tasks")
        );

        mainCalls++;

        if (mainCalls === 1) {
          yield {
            type: "tool_call",
            call: {
              id: "delegate_1",
              name: "delegate_tasks",
              arguments: {
                tasks: [
                  {
                    id: "A",
                    prompt: "Task A",
                    dependsOn: []
                  },
                  {
                    id: "B",
                    prompt: "Task B",
                    dependsOn: []
                  },
                  {
                    id: "C",
                    prompt: "Task C",
                    dependsOn: ["A", "B"]
                  }
                ]
              }
            }
          };

          return;
        }

        const last = messages.at(-1);

        assert.equal(last?.role, "tool");

        assert.ok(
          last?.content.includes("Result A")
        );
        assert.ok(
          last?.content.includes("Result B")
        );

        yield {
          type: "text_delta",
          text: "Main complete"
        };
      }
    };

    const permissions = new PermissionEngine(
      { delegate_tasks: "allow" },
      undefined,
      silentAudit
    );

    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root),
      [
        permissions.asExtension(),
        createDelegationExtension(provider)
      ]
    );

    try {
      await harness.newSession();

      const result =
        await harness.run("Orchestrate");

      assert.equal(result.content, "Main complete");
      assert.equal(mainCalls, 2);
      assert.equal(subagentCalls, 3);
      assert.deepEqual(
        subagentOutputs.sort(),
        ["A", "B", "C"]
      );

    } finally {
      harness.dispose();
    }
  });
});

test("Delegation results can be offloaded and read", async () => {
  await withTemp(async root => {
    const provider: ModelProvider = {
      ...mockProvider,

      async *stream() {
        yield {
          type: "text_delta",
          text: "x".repeat(2048)
        };
      }
    };

    const registry = delegationRegistry(provider);

    const output = await registry.execute({
      id: "call_1",
      name: "delegate_tasks",

      arguments: {
        tasks: [
          { id: "A", prompt: "Task A", dependsOn: [] },
          { id: "B", prompt: "Task B", dependsOn: [] },
          { id: "C", prompt: "Task C", dependsOn: [] },
          { id: "D", prompt: "Task D", dependsOn: [] }
        ]
      }
    });

    assert.ok(
      Buffer.byteLength(output, "utf8") > 8192
    );

    const store = new ArtifactStore(
      path.join(root, "artifacts")
    );

    const offloader = new ToolResultOffloader(store);

    const [transformed] =
      await offloader.transform([{
        role: "tool",
        toolCallId: "call_1",
        content: output
      }]);

    const match = transformed.content.match(
      /artifactId: ([a-f0-9]{64})/
    );

    assert.ok(match);

    const artifactTool =
      createArtifactTool(store);

    const chunk = JSON.parse(
      await artifactTool.execute({
        id: match[1],
        offset: 0,
        limit: 1000
      })
    );

    assert.ok(chunk.content.includes("taskId"));
    assert.ok(chunk.content.includes("x"));
  });
});
