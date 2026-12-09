
import path from "node:path";
import { createHash } from "node:crypto";

import {
  mkdir,
  writeFile,
  readFile
} from "node:fs/promises";

import type { Message } from "../ai/types.js";

export class ArtifactStore {
  constructor(
    private readonly root: string
  ) {}

  private filePath(id: string): string {
    if (!/^[a-f0-9]{64}$/.test(id)) {
      throw new Error("Invalid artifact ID");
    }

    return path.join(this.root, `${id}.txt`);
  }

  async save(content: string): Promise<string> {
    const id = createHash("sha256")
      .update(content)
      .digest("hex");

    await mkdir(this.root, {
      recursive: true,
      mode: 0o700
    });

    try {
      await writeFile(
        this.filePath(id),
        content,
        {
          encoding: "utf8",
          flag: "wx",
          mode: 0o600
        }
      );
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code
        !== "EEXIST"
      ) {
        throw error;
      }

      const existing = await this.read(id);

      if (existing !== content) {
        throw new Error("Artifact content mismatch");
      }
    }

    return id;
  }

  async read(id: string): Promise<string> {
    return readFile(this.filePath(id), "utf8");
  }
}

export class ToolResultOffloader {
  constructor(
    private readonly store: ArtifactStore,
    private readonly thresholdBytes = 8192
  ) {}

  async transform(
    messages: Message[]
  ): Promise<Message[]> {

    const result: Message[] = [];

    for (const message of messages) {
      const bytes = Buffer.byteLength(
        message.content,
        "utf8"
      );

      if (
        message.role !== "tool" ||
        bytes <= this.thresholdBytes
      ) {
        result.push(message);
        continue;
      }

      const artifactId = await this.store.save(
        message.content
      );

      const characters = Array.from(
        message.content
      );

      result.push({
        ...message,

        content: [
          "[Offloaded tool result]",
          `artifactId: ${artifactId}`,
          `originalBytes: ${bytes}`,
          "",
          "Beginning:",
          characters.slice(0, 400).join(""),
          "",
          "Ending:",
          characters.slice(-400).join(""),
          "",
          "Use read_artifact to retrieve more."
        ].join("\n")
      });
    }

    return result;
  }
}
