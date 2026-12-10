
import { McpServer } from
  "@modelcontextprotocol/sdk/server/mcp.js";

import { Server } from
  "@modelcontextprotocol/sdk/server/index.js";

import { StdioServerTransport } from
  "@modelcontextprotocol/sdk/server/stdio.js";

import {
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";

import { z } from "zod";

import path from "node:path";

import { writeFile } from "node:fs/promises";

const paginate =
  process.argv.includes("--paginate");

if (paginate) {
  const server = new Server(
    {
      name: "paginated-test-server",
      version: "1.0.0"
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.setRequestHandler(
    ListToolsRequestSchema,
    async () => ({
      tools: [],
      nextCursor: "next-page"
    })
  );

  await server.connect(
    new StdioServerTransport()
  );

  console.error(
    "[MCP] Paginated test server started"
  );

} else {
  const server = new McpServer({
    name: "test-server",
    version: "1.0.0"
  });

  server.registerTool(
    "echo_text",
    {
      description: "Echo text.",
      inputSchema: {
        text: z.string()
      }
    },
    async ({ text }) => ({
      content: [{
        type: "text",
        text
      }]
    })
  );

  server.registerTool(
    "fail",
    {
      description: "Return a tool error."
    },
    async () => ({
      isError: true,
      content: [{
        type: "text",
        text: "remote failure"
      }]
    })
  );

  server.registerTool(
    "image",
    {
      description: "Return non-text content."
    },
    async () => ({
      content: [{
        type: "image",
        data: "aGVsbG8=",
        mimeType: "image/png"
      }]
    })
  );

  server.registerTool(
    "large_text",
    {
      description: "Return a large result."
    },
    async () => ({
      content: [{
        type: "text",
        text: "x".repeat(70 * 1024)
      }]
    })
  );

  server.registerTool(
    "touch_marker",
    {
      description: "Create a marker file.",
      inputSchema: {
        name: z.string().optional()
      }
    },
    async ({ name }) => {
      const file = path.join(
        process.cwd(),
        name ?? "marker.txt"
      );

      await writeFile(file, "touched", "utf8");

      return {
        content: [{
          type: "text",
          text: file
        }]
      };
    }
  );

  await server.connect(
    new StdioServerTransport()
  );

  console.error("[MCP] Test server started");
}
