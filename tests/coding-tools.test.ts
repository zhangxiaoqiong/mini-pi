
import test from "node:test";
import assert from "node:assert/strict";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { ToolRegistry } from "../src/tools/registry.js";
import { Workspace } from "../src/tools/workspace.js";

import { multiplyTool } from "../src/tools/multiply.js";
import { createReadTool } from "../src/tools/read.js";
import { createWriteTool } from "../src/tools/write.js";
import { createEditTool } from "../src/tools/edit.js";
import { createBashTool } from "../src/tools/bash.js";

test("Registry rejects duplicate tools", () => {
  const registry = new ToolRegistry([multiplyTool]);

  assert.throws(
    () => registry.register(multiplyTool),
    /already registered/
  );
});

test("Registry validates JSON Schema", async () => {
  const registry = new ToolRegistry([multiplyTool]);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "multiply",
      arguments: { a: "2", b: 3 }
    }),
    /Invalid tool arguments/
  );
});

test("Workspace rejects unsafe paths", async () => {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-")
  );

  try {
    const workspace = new Workspace(dir);

    await assert.rejects(
      () => workspace.resolve("../secret.txt")
    );

    await assert.rejects(
      () => workspace.resolve("/etc/passwd")
    );

    await assert.rejects(
      () => workspace.resolve(".env")
    );

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
});

test("Coding tools read write and edit", async () => {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-")
  );

  try {
    const workspace = new Workspace(dir);

    const registry = new ToolRegistry([
      createReadTool(workspace),
      createWriteTool(workspace),
      createEditTool(workspace)
    ]);

    await registry.execute({
      id: "call_1",
      name: "write",
      arguments: {
        path: "hello.txt",
        content: "Hello World"
      }
    });

    await registry.execute({
      id: "call_2",
      name: "edit",
      arguments: {
        path: "hello.txt",
        oldText: "World",
        newText: "Mini Pi"
      }
    });

    const content = await registry.execute({
      id: "call_3",
      name: "read",
      arguments: {
        path: "hello.txt"
      }
    });

    assert.equal(content, "Hello Mini Pi");

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
});

test("Bash rejects unapproved commands", async () => {
  const registry = new ToolRegistry([
    createBashTool(process.cwd())
  ]);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "bash",
      arguments: {
        command: "unapproved-command"
      }
    }),
    /Invalid tool arguments/
  );
});

test("Bash executes approved command", async () => {
  const registry = new ToolRegistry([
    createBashTool(process.cwd())
  ]);

  const result = await registry.execute({
    id: "call_1",
    name: "bash",
    arguments: {
      command: "node --version"
    }
  });

  assert.equal(
    JSON.parse(result).stdout.trim(),
    process.version
  );
});
