
import path from "node:path";

import {
  realpath,
  lstat
} from "node:fs/promises";

export class Workspace {
  constructor(
    private readonly root: string
  ) {}

  async resolve(filePath: string): Promise<string> {
    const root = await realpath(this.root);

    if (path.isAbsolute(filePath)) {
      throw new Error("Absolute paths are not allowed");
    }

    const target = path.resolve(root, filePath);
    const relative = path.relative(root, target);

    if (
      !relative ||
      relative === ".." ||
      relative.startsWith(".." + path.sep) ||
      path.isAbsolute(relative)
    ) {
      throw new Error("Path is outside workspace");
    }

    // Reject hidden files and symbolic links.
    let current = root;

    for (const part of relative.split(path.sep)) {
      if (part.startsWith(".")) {
        throw new Error("Hidden paths are not allowed");
      }

      current = path.join(current, part);

      try {
        const stat = await lstat(current);

        if (stat.isSymbolicLink()) {
          throw new Error(
            "Symbolic links are not allowed"
          );
        }

        if (stat.isFile() && stat.nlink > 1) {
          throw new Error(
            "Hard-linked files are not allowed"
          );
        }

      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code
          !== "ENOENT"
        ) {
          throw error;
        }
      }
    }

    return target;
  }
}
