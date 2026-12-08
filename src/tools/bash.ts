
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath } from "node:fs/promises";

import type { Tool } from "./types.js";

const execFileAsync = promisify(execFile);

export function createBashTool(
  workspaceRoot: string
): Tool {
  return {
    name: "bash",

    description:
      "Run an approved diagnostic command. " +
      "Supported: node --version, node --help.",

    parameters: {
      type: "object",
      properties: {
        command: {
          type: "string",
          enum: [
            "node --version",
            "node --help"
          ]
        }
      },
      required: ["command"],
      additionalProperties: false
    },

    async execute(args, signal) {
      let commandArgs: string[];

      switch (args.command) {
        case "node --version":
          commandArgs = ["--version"];
          break;

        case "node --help":
          commandArgs = ["--help"];
          break;

        default:
          throw new Error("Command is not allowed");
      }

      const result = await execFileAsync(
        process.execPath,
        commandArgs,
        {
          cwd: await realpath(workspaceRoot),
          shell: false,
          timeout: 10000,
          maxBuffer: 64 * 1024,
          signal,

          env: {
            PATH: process.env.PATH ?? "",
            LANG: "en_US.UTF-8"
          }
        }
      );

      return JSON.stringify({
        stdout: result.stdout,
        stderr: result.stderr
      });
    }
  };
}
