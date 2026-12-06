
import { writeFile } from "node:fs/promises";

import type { Tool } from "./types.js";
import type { Workspace } from "./workspace.js";

export function createWriteTool(
  workspace: Workspace
): Tool {
  return {
    name: "write",

    description:
      "Create a new UTF-8 text file. " +
      "Does not overwrite existing files.",

    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          minLength: 1
        },
        content: {
          type: "string",
          maxLength: 65536
        }
      },
      required: ["path", "content"],
      additionalProperties: false
    },

    async execute(args) {
      const target = await workspace.resolve(
        args.path as string
      );

      await writeFile(
        target,
        args.content as string,
        {
          encoding: "utf8",
          flag: "wx"
        }
      );

      return JSON.stringify({
        success: true,
        path: args.path
      });
    }
  };
}
