
import { stat } from "node:fs/promises";

import type { Tool } from "./types.js";
import type { Workspace } from "./workspace.js";

import { readText } from "./file.js";

const MAX_FILE_SIZE = 128 * 1024;

export function createReadTool(
  workspace: Workspace
): Tool {
  return {
    name: "read",
    concurrency: "parallel",

    description:
      "Read a UTF-8 text file in the workspace.",

    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          minLength: 1
        }
      },
      required: ["path"],
      additionalProperties: false
    },

    async execute(args) {
      const target = await workspace.resolve(
        args.path as string
      );

      const info = await stat(target);

      if (!info.isFile()) {
        throw new Error("Not a regular file");
      }

      if (info.size > MAX_FILE_SIZE) {
        throw new Error("File exceeds size limit");
      }

      return readText(target);
    }
  };
}
