
import test from "node:test";
import assert from "node:assert/strict";

import path from "node:path";
import { tmpdir } from "node:os";

import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink
} from "node:fs/promises";

import { SkillLoader } from "../src/skills/loader.js";

import {
  createSkillTool
} from "../src/tools/skill.js";

import {
  SKILL_LIMITS
} from "../src/skills/limits.js";

import {
  ExtensionManager
} from "../src/extensions/manager.js";

import {
  executeHook
} from "../src/extensions/execution.js";

import { ToolRegistry } from "../src/tools/registry.js";
import { multiplyTool } from "../src/tools/multiply.js";

import { AgentHarness } from "../src/harness/harness.js";
import { SessionStore } from "../src/session/store.js";

import {
  createHarnessConfig
} from "../src/harness/config.js";

import {
  ArtifactStore,
  ToolResultOffloader
} from "../src/context/offload.js";

import type {
  ModelProvider
} from "../src/ai/provider.js";

import type {
  ToolMessage
} from "../src/ai/types.js";

async function withTemp(
  fn: (root: string) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(
    path.join(tmpdir(), "mini-pi-skills-")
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

async function createSkill(
  root: string,
  name = "code-review",
  description = "Review source code",
  body = "# Review\nCheck protocol invariants."
): Promise<void> {
  const dir = path.join(root, name);

  await mkdir(dir, { recursive: true });

  await writeFile(
    path.join(dir, "SKILL.md"),
    [
      "---",
      `name: ${name}`,
      `description: ${description}`,
      "---",
      body
    ].join("\n")
  );
}

function createProvider(
  onStream?: () => void
): ModelProvider {
  return {
    model: "mock-extension",

    async complete() {
      throw new Error("Not used");
    },

    async *stream() {
      onStream?.();

      yield {
        type: "text_delta",
        text: "Done"
      };
    }
  };
}

test("Skill catalog excludes full instructions", async () => {
  await withTemp(async root => {
    await createSkill(root);

    const loader = new SkillLoader(root);
    await loader.load();

    assert.deepEqual(loader.list(), [{
      name: "code-review",
      description: "Review source code"
    }]);

    const tool = createSkillTool(loader);

    assert.ok(
      !tool.description.includes("protocol invariants")
    );

    assert.ok(tool.description.includes("code-review"));
  });
});

test("Skill instructions can be loaded on demand", async () => {
  await withTemp(async root => {
    await createSkill(root);

    const loader = new SkillLoader(root);
    await loader.load();

    const registry = new ToolRegistry([
      createSkillTool(loader)
    ]);

    const result = await registry.execute({
      id: "call_1",
      name: "load_skill",
      arguments: { name: "code-review" }
    });

    const parsed = JSON.parse(result);

    assert.ok(
      parsed.instructions.includes(
        "Check protocol invariants"
      )
    );

    assert.ok(
      parsed.notice.includes("not additional authorization")
    );
  });
});

test("Before hook blocks tool execution", async () => {
  let executed = false;

  const manager = new ExtensionManager([{
    name: "deny",

    hooks: {
      beforeToolCall() {
        throw new Error("Permission denied");
      }
    }
  }]);

  const tool = manager.wrapTool({
    ...multiplyTool,

    async execute(args) {
      executed = true;
      return multiplyTool.execute(args);
    }
  }, "session-1");

  const registry = new ToolRegistry([tool]);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "multiply",
      arguments: { a: 2, b: 3 }
    }),
    /Permission denied/
  );

  assert.equal(executed, false);
});

test("After hook failure does not invalidate tool result", async () => {
  const manager = new ExtensionManager([{
    name: "broken-observer",

    hooks: {
      afterToolCall() {
        throw new Error("Audit failed");
      }
    }
  }]);

  const registry = new ToolRegistry([
    manager.wrapTool(multiplyTool, "session-1")
  ]);

  const result = await registry.execute({
    id: "call_1",
    name: "multiply",
    arguments: { a: 2, b: 3 }
  });

  assert.deepEqual(
    JSON.parse(result),
    { result: 6 }
  );
});

test("Schema validation precedes before hooks", async () => {
  let called = false;

  const manager = new ExtensionManager([{
    name: "observer",

    hooks: {
      beforeToolCall() {
        called = true;
      }
    }
  }]);

  const registry = new ToolRegistry([
    manager.wrapTool(multiplyTool, "session-1")
  ]);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "multiply",
      arguments: { a: "2", b: 3 }
    }),
    /Invalid tool arguments/
  );

  assert.equal(called, false);
});

test("Harness runs lifecycle hooks", async () => {
  await withTemp(async root => {
    const events: string[] = [];

    const provider: ModelProvider = {
      model: "mock-extension",

      async complete() {
        throw new Error("Not used");
      },

      async *stream() {
        events.push("model");

        yield {
          type: "text_delta",
          text: "Done"
        };
      }
    };

    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root),
      [{
        name: "observer",

        hooks: {
          beforeRun() {
            events.push("before");
          },

          afterRun(_context, outcome) {
            events.push(outcome.status);
          }
        }
      }]
    );

    await harness.newSession();
    await harness.run("Hello");

    assert.deepEqual(events, [
      "before",
      "model",
      "completed"
    ]);

    harness.dispose();
  });
});

test("Extension tools are available to the agent", async () => {
  await withTemp(async root => {
    let turns = 0;

    const provider: ModelProvider = {
      model: "mock-custom-tool",

      async complete() {
        throw new Error("Not used");
      },

      async *stream(messages, tools) {
        turns++;

        assert.ok(
          tools?.some(t => t.name === "custom_echo")
        );

        if (turns === 1) {
          yield {
            type: "tool_call",
            call: {
              id: "echo_1",
              name: "custom_echo",
              arguments: { text: "Mini Pi" }
            }
          };

        } else {
          assert.equal(
            messages.at(-1)?.content,
            "Mini Pi"
          );

          yield {
            type: "text_delta",
            text: "Done"
          };
        }
      }
    };

    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root),
      [{
        name: "echo-extension",

        tools: [{
          name: "custom_echo",
          description: "Echo input",

          parameters: {
            type: "object",
            properties: {
              text: { type: "string" }
            },
            required: ["text"],
            additionalProperties: false
          },

          async execute(args) {
            return args.text as string;
          }
        }]
      }]
    );

    await harness.newSession();
    await harness.run("Use custom echo");

    assert.equal(turns, 2);

    harness.dispose();
  });
});

test("Skill result exceeds limit", async () => {
  await withTemp(async root => {
    await createSkill(
      root,
      "large-skill",
      "Large skill",
      "x".repeat(7000)
    );

    const loader = new SkillLoader(root);

    await assert.rejects(
      () => loader.load(),
      /Skill result exceeds size limit/
    );
  });
});

test("Skill result survives offloading", async () => {
  await withTemp(async root => {
    await createSkill(
      root,
      "medium-skill",
      "Medium skill",
      "y".repeat(5000)
    );

    const loader = new SkillLoader(root);
    await loader.load();

    const tool = createSkillTool(loader);

    const result = await tool.execute({
      name: "medium-skill"
    });

    assert.ok(
      Buffer.byteLength(result, "utf8") <=
      SKILL_LIMITS.maxResultBytes
    );

    const store = new ArtifactStore(
      path.join(root, "artifacts")
    );

    const offloader = new ToolResultOffloader(store);

    const message: ToolMessage = {
      role: "tool",
      toolCallId: "call_1",
      content: result
    };

    const [transformed] =
      await offloader.transform([message]);

    assert.equal(transformed.role, "tool");

    if (transformed.role === "tool") {
      assert.equal(transformed.content, result);
    }
  });
});

test("Catalog size limit", async () => {
  await withTemp(async root => {
    for (let i = 0; i < 20; i++) {
      await createSkill(
        root,
        `skill-${String(i).padStart(2, "0")}`,
        "d".repeat(250),
        "Body"
      );
    }

    const loader = new SkillLoader(root);

    await assert.rejects(
      () => loader.load(),
      /Skill catalog exceeds size limit/
    );
  });
});

test("Skill count limit", async () => {
  await withTemp(async root => {
    for (let i = 0; i < 21; i++) {
      await createSkill(
        root,
        `skill-${String(i).padStart(2, "0")}`,
        "x",
        "Body"
      );
    }

    const loader = new SkillLoader(root);

    await assert.rejects(
      () => loader.load(),
      /Too many registered skills/
    );
  });
});

test("Invalid frontmatter", async () => {
  await withTemp(async root => {
    const dir = path.join(root, "bad");

    await mkdir(dir, { recursive: true });

    await writeFile(
      path.join(dir, "SKILL.md"),
      "# no frontmatter"
    );

    const loader = new SkillLoader(root);

    await assert.rejects(
      () => loader.load(),
      /Invalid skill frontmatter/
    );
  });
});

test("Skill path escapes project root", async () => {
  await withTemp(async projectRoot => {
    await withTemp(async outsideRoot => {
      await createSkill(
        outsideRoot,
        "outside",
        "Outside"
      );

      const loader = new SkillLoader(
        outsideRoot,
        projectRoot
      );

      await assert.rejects(
        () => loader.load(),
        /outside project root/
      );
    });
  });
});

test("Skill root symlink escape is rejected", async t => {
  await withTemp(async projectRoot => {
    await withTemp(async outsideRoot => {
      const outsideSkills = path.join(
        outsideRoot,
        "skills"
      );

      await createSkill(
        outsideSkills,
        "outside",
        "Outside"
      );

      const agentsLink = path.join(
        projectRoot,
        ".agents"
      );

      try {
        await symlink(
          outsideRoot,
          agentsLink,
          process.platform === "win32"
            ? "junction"
            : "dir"
        );

      } catch {
        t.skip("symlinks are not supported");
        return;
      }

      const loader = new SkillLoader(
        path.join(agentsLink, "skills"),
        projectRoot
      );

      await assert.rejects(
        () => loader.load(),
        /outside project root/
      );
    });
  });
});

test("Skill supports UTF-8 BOM", async () => {
  await withTemp(async root => {
    const dir = path.join(root, "bom-skill");

    await mkdir(dir, { recursive: true });

    const bom = String.fromCharCode(0xfeff);

    await writeFile(
      path.join(dir, "SKILL.md"),
      bom + [
        "---",
        "name: bom-skill",
        "description: BOM skill",
        "---",
        "Body"
      ].join("\n")
    );

    const loader = new SkillLoader(root);
    await loader.load();

    assert.deepEqual(loader.list(), [{
      name: "bom-skill",
      description: "BOM skill"
    }]);
  });
});

test("Skill rejects control characters", async () => {
  await withTemp(async root => {
    await createSkill(
      root,
      "control-skill",
      "Control skill",
      "Bad" + String.fromCharCode(7) + "body"
    );

    const loader = new SkillLoader(root);

    await assert.rejects(
      () => loader.load(),
      /control characters/
    );
  });
});

test("BeforeRun rejects execution", async () => {
  await withTemp(async root => {
    let called = false;

    const provider = createProvider(() => {
      called = true;
    });

    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root),
      [{
        name: "deny-run",

        hooks: {
          beforeRun() {
            throw new Error("Run denied");
          }
        }
      }]
    );

    await harness.newSession();

    await assert.rejects(
      () => harness.run("Hello"),
      /Run denied/
    );

    assert.equal(called, false);
    assert.equal(harness.lastRunAborted, false);

    harness.dispose();
  });
});

test("Abort during beforeRun", async () => {
  await withTemp(async root => {
    let called = false;

    let signalStarted!: () => void;

    const started = new Promise<void>(resolve => {
      signalStarted = resolve;
    });

    const provider = createProvider(() => {
      called = true;
    });

    const harness = new AgentHarness(
      provider,
      createHarnessConfig(root),
      [{
        name: "blocking",

        hooks: {
          beforeRun(context) {
            signalStarted();

            return new Promise<void>(
              (_resolve, reject) => {
                context.signal.addEventListener(
                  "abort",
                  () => reject(context.signal.reason),
                  { once: true }
                );
              }
            );
          }
        }
      }]
    );

    await harness.newSession();

    const runPromise = harness.run("Hello");

    await started;

    assert.equal(harness.abort(), true);

    await assert.rejects(runPromise);

    assert.equal(called, false);
    assert.equal(harness.lastRunAborted, true);

    harness.dispose();
  });
});

test("Cooperative hook timeout", async () => {
  const startedAt = Date.now();

  await assert.rejects(
    () => executeHook(
      signal => new Promise<void>(
        (_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => reject(signal.reason),
            { once: true }
          );
        }
      ),
      undefined,
      25
    )
  );

  assert.ok(Date.now() - startedAt >= 15);
});

test("Hook timeout releases control flow", async () => {
  const startedAt = Date.now();

  await assert.rejects(
    () => executeHook(
      () => new Promise<void>(() => {}),
      undefined,
      25
    )
  );

  assert.ok(Date.now() - startedAt >= 15);
});

test("Failed initialization leaves no session", async () => {
  await withTemp(async root => {
    const dir = path.join(
      root,
      ".agents",
      "skills",
      "bad"
    );

    await mkdir(dir, { recursive: true });

    await writeFile(
      path.join(dir, "SKILL.md"),
      "# invalid"
    );

    const harness = new AgentHarness(
      createProvider(),
      createHarnessConfig(root)
    );

    await assert.rejects(
      () => harness.newSession(),
      /Invalid skill frontmatter/
    );

    assert.deepEqual(
      await harness.listSessions(),
      []
    );

    harness.dispose();
  });
});

test("Hook cannot mutate actual arguments", async () => {
  const manager = new ExtensionManager([{
    name: "mutator",

    hooks: {
      beforeToolCall(context) {
        context.args.a = 999;
      }
    }
  }]);

  const registry = new ToolRegistry([
    manager.wrapTool(multiplyTool, "session-1")
  ]);

  const result = await registry.execute({
    id: "call_1",
    name: "multiply",
    arguments: { a: 2, b: 3 }
  });

  assert.deepEqual(
    JSON.parse(result),
    { result: 6 }
  );
});

for (const fail of [false, true]) {
  test("Stop during persistence preserves " + (fail ? "failure" : "success"), async t => {
    await withTemp(async root => {
      const harness = new AgentHarness(createProvider(), createHarnessConfig(root));
      await harness.newSession();
      const append = SessionStore.prototype.appendRun;
      t.mock.method(SessionStore.prototype, "appendRun", async function (
        this: SessionStore, ...args: Parameters<typeof append>
      ) {
        assert.equal(harness.abort(), true);
        if (fail) throw new Error("Disk full");
        await append.apply(this, args);
      });
      if (fail) {
        await assert.rejects(harness.run("one"), /Disk full/);
        assert.equal(harness.lastRunOutcome, "persistence_failed");
        await assert.rejects(harness.run("two"), /reload before running/);
      } else {
        await harness.run("one");
        assert.equal(harness.lastRunOutcome, "completed");
      }
      assert.equal(harness.lastRunAborted, false);
      harness.dispose();
    });
  });
}
