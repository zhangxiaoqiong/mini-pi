
import { stat } from "node:fs/promises";

import type { Tool } from "./types.js";
import type { Workspace } from "./workspace.js";

import {
  readText,
  writeText
} from "./file.js";

export function createEditTool(
  workspace: Workspace
): Tool {
  return {
    name: "edit",

    description:
      "Replace one exact, unique occurrence " +
      "of oldText in an existing text file.",

    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          minLength: 1
        },
        oldText: {
          type: "string",
          minLength: 1,
          maxLength: 65536
        },
        newText: {
          type: "string",
          maxLength: 65536
        }
      },
      required: [
        "path",
        "oldText",
        "newText"
      ],
      additionalProperties: false
    },

    async execute(args) {
      const target = await workspace.resolve(
        args.path as string
      );

      const oldText = args.oldText as string;
      const newText = args.newText as string;

      const info = await stat(target);

      if (!info.isFile() || info.size > 128 * 1024) {
        throw new Error("Invalid file type or size");
      }

      const content = await readText(target);

      const index = content.indexOf(oldText);

      if (index === -1) {
        throw new Error("oldText not found");
      }

      if (content.indexOf(oldText, index + 1) !== -1) {
        throw new Error("oldText is not unique");
      }

      const updated =
        content.slice(0, index) +
        newText +
        content.slice(index + oldText.length);

      if (Buffer.byteLength(updated) > 128 * 1024) {
        throw new Error("Updated file is too large");
      }

      await writeText(target, updated);

      return JSON.stringify({
        success: true,
        path: args.path
      });
    }
  };
}
