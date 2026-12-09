
import path from "node:path";

import {
  lstat,
  readFile
} from "node:fs/promises";

export interface ProjectResource {
  path: string;
  content: string;
}

export class ResourceLoader {
  constructor(
    private readonly projectRoot: string
  ) {}

  async load(): Promise<ProjectResource[]> {
    const target = path.join(
      this.projectRoot,
      "AGENTS.md"
    );

    try {
      const info = await lstat(target);

      if (
        info.isSymbolicLink() ||
        !info.isFile()
      ) {
        throw new Error(
          "Invalid project instruction file"
        );
      }

      const maxBytes = 16 * 1024;

      if (info.size > maxBytes) {
        throw new Error(
          "AGENTS.md exceeds size limit"
        );
      }

      const content = await readFile(
        target,
        "utf8"
      );

      if (
        Buffer.byteLength(content, "utf8")
        > maxBytes
      ) {
        throw new Error(
          "AGENTS.md exceeds size limit"
        );
      }

      return [{
        path: "AGENTS.md",
        content
      }];

    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code
        === "ENOENT"
      ) {
        return [];
      }

      throw error;
    }
  }
}
