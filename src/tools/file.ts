
import {
  readFile,
  writeFile,
  appendFile,
  readdir,
  mkdir
} from "node:fs/promises";

import path from "node:path";

// Read a UTF-8 text file.
export async function readText(
  filePath: string
): Promise<string> {
  return readFile(filePath, "utf8");
}

// Write a UTF-8 text file.
export async function writeText(
  filePath: string,
  content: string
): Promise<void> {
  await mkdir(path.dirname(filePath), {
    recursive: true
  });

  await writeFile(filePath, content, "utf8");
}

// Append content to a text file.
export async function appendText(
  filePath: string,
  content: string
): Promise<void> {
  await appendFile(filePath, content, "utf8");
}

// List directory entries.
export async function listDirectory(
  dirPath: string
): Promise<string[]> {
  return readdir(dirPath);
}
