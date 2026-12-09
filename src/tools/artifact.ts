
import type { Tool } from "./types.js";

import type {
  ArtifactStore
} from "../context/offload.js";

export function createArtifactTool(
  store: ArtifactStore
): Tool {
  return {
    name: "read_artifact",

    description:
      "Read a bounded portion of an offloaded " +
      "tool result by artifact ID. " +
      "Offset is measured in Unicode characters.",

    concurrency: "parallel",

    parameters: {
      type: "object",

      properties: {
        id: {
          type: "string",
          pattern: "^[a-f0-9]{64}$"
        },

        offset: {
          type: "integer",
          minimum: 0,
          maximum: 1000000000
        },

        limit: {
          type: "integer",
          minimum: 1,
          maximum: 1000
        }
      },

      required: ["id", "offset", "limit"],
      additionalProperties: false
    },

    async execute(args, signal) {
      signal?.throwIfAborted();

      const content = await store.read(
        args.id as string
      );

      signal?.throwIfAborted();

      const characters = Array.from(content);
      const offset = args.offset as number;
      const limit = args.limit as number;

      if (offset > characters.length) {
        throw new Error("Invalid artifact offset");
      }

      const end = Math.min(
        offset + limit,
        characters.length
      );

      return JSON.stringify({
        content: characters
          .slice(offset, end)
          .join(""),

        nextOffset: end,

        done: end >= characters.length
      });
    }
  };
}
