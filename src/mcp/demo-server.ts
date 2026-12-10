
import { McpServer } from
  "@modelcontextprotocol/sdk/server/mcp.js";

import { StdioServerTransport } from
  "@modelcontextprotocol/sdk/server/stdio.js";

import { z } from "zod";

const server = new McpServer({
  name: "statistics-server",
  version: "1.0.0"
});

server.registerTool(
  "calculate_mean",

  {
    description:
      "Calculate the arithmetic mean of numbers.",

    inputSchema: {
      values: z
        .array(z.number().finite())
        .min(1)
        .max(1000)
    }
  },

  async ({ values }) => {
    // Scale before summation to reduce overflow risk.
    const mean = values.reduce(
      (sum, value) => sum + value / values.length,
      0
    );

    if (!Number.isFinite(mean)) {
      return {
        isError: true,
        content: [{
          type: "text",
          text: "Numeric overflow"
        }]
      };
    }

    return {
      content: [{
        type: "text",

        text: JSON.stringify({
          count: values.length,
          mean
        })
      }]
    };
  }
);

const transport = new StdioServerTransport();

await server.connect(transport);

console.error("[MCP] Statistics server started");
