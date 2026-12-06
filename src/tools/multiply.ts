
import type { Tool } from "./types.js";

export const multiplyTool: Tool = {
  name: "multiply",

  description:
    "Calculate the product of two numbers. " +
    "Use this tool for multiplication tasks.",

  parameters: {
    type: "object",
    properties: {
      a: { type: "number" },
      b: { type: "number" }
    },
    required: ["a", "b"],
    additionalProperties: false
  },

  async execute(args): Promise<string> {
    const { a, b } = args;

    if (
      Object.keys(args).length !== 2 ||
      typeof a !== "number" ||
      typeof b !== "number" ||
      !Number.isFinite(a) ||
      !Number.isFinite(b)
    ) {
      throw new Error("Invalid multiply arguments");
    }

    const result = a * b;

    if (!Number.isFinite(result)) {
      throw new Error("Result exceeds numeric range");
    }

    return JSON.stringify({ result });
  }
};
