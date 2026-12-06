
import test from "node:test";
import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  readText,
  writeText,
  appendText,
  listDirectory
} from "../src/tools/file.js";

import { readLines } from "../src/tools/stream.js";

import {
  runCommand
} from "../src/tools/process.js";

test("File system operations", async () => {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-")
  );

  try {
    const file = path.join(dir, "demo.txt");

    await writeText(file, "Hello");
    await appendText(file, " Mini Pi");

    assert.equal(
      await readText(file),
      "Hello Mini Pi"
    );

    assert.deepEqual(
      await listDirectory(dir),
      ["demo.txt"]
    );
  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
});

test("Stream reads lines", async () => {
  const dir = await mkdtemp(
    path.join(tmpdir(), "mini-pi-")
  );

  try {
    const file = path.join(dir, "demo.txt");

    await writeText(file, "A\nB\nC\n");

    const lines: string[] = [];

    for await (const line of readLines(file)) {
      lines.push(line);
    }

    assert.deepEqual(lines, ["A", "B", "C"]);
  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
});

test("Child process execution", async () => {
  const result = await runCommand(
    process.execPath,
    ["-e", "console.log(1 + 2 + 3)"]
  );

  assert.equal(result.exitCode, 0);
  assert.equal(stripVTControlCharacters(result.stdout).trim(), "6");
  assert.equal(result.stderr, "");
});

test("Child process failure", async () => {
  const result = await runCommand(
    process.execPath,
    ["-e", "process.exit(2)"]
  );

  assert.equal(result.exitCode, 2);
});
