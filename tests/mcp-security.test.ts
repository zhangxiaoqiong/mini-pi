
import test from "node:test";
import assert from "node:assert/strict";

import path from "node:path";

import {
  mkdtemp,
  rm,
  access
} from "node:fs/promises";

import { tmpdir } from "node:os";

import {
  PermissionEngine
} from "../src/security/permissions.js";

import type {
  PermissionAuditEvent,
  PermissionAuditLogger,
  PermissionDecision
} from "../src/security/permissions.js";

import {
  ExtensionManager
} from "../src/extensions/manager.js";

import { ToolRegistry } from "../src/tools/registry.js";
import { multiplyTool } from "../src/tools/multiply.js";

import {
  McpConnection
} from "../src/mcp/client.js";

import type {
  ApprovedMcpTool,
  McpServerConfig
} from "../src/mcp/client.js";

import { MCP_LIMITS } from "../src/mcp/limits.js";

const projectRoot = process.cwd();

const demoServer = path.join(
  projectRoot,
  "dist",
  "mcp",
  "demo-server.js"
);

const testServer = path.join(
  projectRoot,
  "dist",
  "mcp",
  "test-server.js"
);

const context = {
  sessionId: "test-session",
  name: "multiply",
  args: { a: 2, b: 3 }
};

const silentAudit: PermissionAuditLogger = () => {};

function meanTool(): ApprovedMcpTool {
  return {
    remoteName: "calculate_mean",
    description: "Calculate mean",

    parameters: {
      type: "object",

      properties: {
        values: {
          type: "array",
          items: { type: "number" },
          minItems: 1,
          maxItems: 1000
        }
      },

      required: ["values"],
      additionalProperties: false
    }
  };
}

function mcpConfig(
  id: string,
  allowedTools: ApprovedMcpTool[],
  args: string[] = [demoServer],
  cwd = projectRoot
): McpServerConfig {
  return {
    id,
    command: process.execPath,
    args,
    cwd,
    allowedTools
  };
}

async function withTemp(
  fn: (root: string) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(
    path.join(tmpdir(), "mini-pi-mcp-")
  );

  try {
    await fn(root);

  } finally {
    await rm(root, {
      recursive: true,
      force: true
    });
  }
}

async function waitForDead(
  pid: number
): Promise<boolean> {
  for (let i = 0; i < 50; i++) {
    try {
      process.kill(pid, 0);

    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code
        === "ESRCH"
      ) {
        return true;
      }

      throw error;
    }

    await new Promise(resolve =>
      setTimeout(resolve, 20)
    );
  }

  return false;
}

test("Permissions deny unknown tools by default", async () => {
  const engine = new PermissionEngine(
    {},
    undefined,
    silentAudit
  );

  assert.equal(
    engine.decision("unknown"),
    "deny"
  );

  await assert.rejects(
    () => engine.authorize({
      ...context,
      name: "unknown"
    }),
    /Permission denied/
  );
});

test("Explicitly allowed tools are authorized", async () => {
  const engine = new PermissionEngine({
    multiply: "allow"
  }, undefined, silentAudit);

  await engine.authorize(context);
});

test("Ask permission denies without approval handler", async () => {
  const engine = new PermissionEngine({
    multiply: "ask"
  }, undefined, silentAudit);

  await assert.rejects(
    () => engine.authorize(context),
    /Permission denied/
  );
});

test("Ask permission accepts explicit approval", async () => {
  const engine = new PermissionEngine(
    { multiply: "ask" },

    async request => {
      assert.equal(request.name, "multiply");
      return true;
    },

    silentAudit
  );

  await engine.authorize(context);
});

test("Ask permission rejects declined approval", async () => {
  const engine = new PermissionEngine(
    { multiply: "ask" },
    async () => false,
    silentAudit
  );

  await assert.rejects(
    () => engine.authorize(context),
    /Permission denied/
  );
});

test("Cancelled approval cannot authorize a tool", async () => {
  const controller = new AbortController();

  const engine = new PermissionEngine(
    { multiply: "ask" },

    async () => {
      controller.abort();
      return true;
    },

    silentAudit
  );

  await assert.rejects(
    () => engine.authorize({
      ...context,
      signal: controller.signal
    }),
    { name: "AbortError" }
  );
});

test("Permission hook blocks actual execution", async () => {
  let executed = false;

  const events: PermissionAuditEvent[] = [];

  const engine = new PermissionEngine(
    { multiply: "deny" },
    undefined,
    event => events.push(event)
  );

  const manager = new ExtensionManager([
    engine.asExtension()
  ]);

  const registry = new ToolRegistry([
    manager.wrapTool({
      ...multiplyTool,

      async execute(args) {
        executed = true;
        return multiplyTool.execute(args);
      }
    }, "test-session")
  ]);

  await assert.rejects(
    () => registry.execute({
      id: "call_1",
      name: "multiply",
      arguments: { a: 2, b: 3 }
    }),
    /Permission denied/
  );

  assert.equal(executed, false);

  assert.equal(events.length, 1);
  assert.equal(events[0].type, "permission_denied");
  assert.equal(events[0].tool, "multiply");
});

test("MCP connects and invokes an approved tool", async () => {
  const mcp = new McpConnection(
    mcpConfig("stats", [meanTool()])
  );

  try {
    await mcp.connect();

    const tools = await mcp.getTools();

    assert.equal(tools.length, 1);
    assert.equal(
      tools[0].name,
      "mcp_stats_calculate_mean"
    );

    const registry = new ToolRegistry(tools);

    const result = await registry.execute({
      id: "mcp_call_1",
      name: "mcp_stats_calculate_mean",
      arguments: {
        values: [10, 20, 30, 40, 50]
      }
    });

    assert.deepEqual(
      JSON.parse(result),
      {
        count: 5,
        mean: 30
      }
    );

  } finally {
    await mcp.close();
  }
});

test("Missing remote tool is rejected", async () => {
  const missing: ApprovedMcpTool = {
    remoteName: "missing_tool",
    description: "Missing tool",
    parameters: { type: "object" }
  };

  const mcp = new McpConnection(
    mcpConfig("missing", [missing])
  );

  try {
    await mcp.connect();

    await assert.rejects(
      () => mcp.getTools(),
      /Missing MCP tool/
    );

  } finally {
    await mcp.close();
  }
});

test("Paginated discovery is rejected", async () => {
  const mcp = new McpConnection(
    mcpConfig(
      "paged",
      [meanTool()],
      [testServer, "--paginate"]
    )
  );

  try {
    await mcp.connect();

    await assert.rejects(
      () => mcp.getTools(),
      /Paginated MCP discovery is unsupported/
    );

  } finally {
    await mcp.close();
  }
});

test("Duplicate approved MCP tools are rejected", () => {
  assert.throws(
    () => new McpConnection(
      mcpConfig("dup", [
        meanTool(),
        meanTool()
      ])
    ),
    /Duplicate MCP tool/
  );
});

test("Remote MCP error result is rejected", async () => {
  const fail: ApprovedMcpTool = {
    remoteName: "fail",
    description: "Fail",
    parameters: { type: "object" }
  };

  const mcp = new McpConnection(
    mcpConfig(
      "fail",
      [fail],
      [testServer]
    )
  );

  try {
    await mcp.connect();

    const [tool] = await mcp.getTools();

    const registry = new ToolRegistry([tool]);

    await assert.rejects(
      () => registry.execute({
        id: "fail_1",
        name: tool.name,
        arguments: {}
      }),
      /Remote MCP tool execution failed/
    );

  } finally {
    await mcp.close();
  }
});

test("Unsupported MCP content is rejected", async () => {
  const image: ApprovedMcpTool = {
    remoteName: "image",
    description: "Image",
    parameters: { type: "object" }
  };

  const mcp = new McpConnection(
    mcpConfig(
      "image",
      [image],
      [testServer]
    )
  );

  try {
    await mcp.connect();

    const [tool] = await mcp.getTools();

    const registry = new ToolRegistry([tool]);

    await assert.rejects(
      () => registry.execute({
        id: "image_1",
        name: tool.name,
        arguments: {}
      }),
      /Unsupported MCP result content/
    );

  } finally {
    await mcp.close();
  }
});

test("Oversized MCP result is rejected", async () => {
  const large: ApprovedMcpTool = {
    remoteName: "large_text",
    description: "Large text",
    parameters: { type: "object" }
  };

  const mcp = new McpConnection(
    mcpConfig(
      "large",
      [large],
      [testServer]
    )
  );

  try {
    await mcp.connect();

    const [tool] = await mcp.getTools();

    const registry = new ToolRegistry([tool]);

    await assert.rejects(
      () => registry.execute({
        id: "large_1",
        name: tool.name,
        arguments: {}
      }),
      /MCP result exceeds size limit/
    );

  } finally {
    await mcp.close();
  }
});

test("MCP connection failure is surfaced", async () => {
  const mcp = new McpConnection({
    id: "broken",

    command: process.execPath,

    args: ["-e", "process.exit(1)"],

    cwd: projectRoot,
    allowedTools: [meanTool()]
  });

  try {
    await assert.rejects(
      () => mcp.connect()
    );

  } finally {
    await mcp.close().catch(() => {});
  }
});

test("MCP close terminates the child process", async () => {
  const mcp = new McpConnection(
    mcpConfig("close", [meanTool()])
  );

  await mcp.connect();

  const pid = mcp.pid;

  if (pid === null) {
    throw new Error("MCP child pid is missing");
  }

  await mcp.close();

  assert.equal(mcp.pid, null);
  assert.equal(
    await waitForDead(pid),
    true
  );
});

test("Permission denies MCP tool before remote execution", async () => {
  await withTemp(async cwd => {
    const touch: ApprovedMcpTool = {
      remoteName: "touch_marker",
      description: "Touch marker",

      parameters: {
        type: "object",

        properties: {
          name: { type: "string" }
        },

        additionalProperties: false
      }
    };

    const mcp = new McpConnection(
      mcpConfig(
        "policy",
        [touch],
        [testServer],
        cwd
      )
    );

    try {
      await mcp.connect();

      const [tool] = await mcp.getTools();

      const marker = path.join(cwd, "marker.txt");

      // Sanity check: the remote tool would create
      // a side effect if it were executed.
      const direct = new ToolRegistry([tool]);

      await direct.execute({
        id: "direct_1",
        name: tool.name,
        arguments: { name: "marker.txt" }
      });

      await access(marker);
      await rm(marker);

      // Permission denial must prevent the remote
      // side effect, not merely return an error.
      const engine = new PermissionEngine(
        { [tool.name]: "deny" },
        undefined,
        silentAudit
      );

      const manager = new ExtensionManager([
        engine.asExtension()
      ]);

      const denied = new ToolRegistry([
        manager.wrapTool(tool, "test-session")
      ]);

      await assert.rejects(
        () => denied.execute({
          id: "denied_1",
          name: tool.name,
          arguments: { name: "marker.txt" }
        }),
        /Permission denied/
      );

      await assert.rejects(
        () => access(marker),
        /ENOENT/
      );

    } finally {
      await mcp.close();
    }
  });
});

test("Approval hook timeout releases control flow", async () => {
  let executed = false;

  const engine = new PermissionEngine(
    { multiply: "ask" },

    () => new Promise<boolean>(() => {}),

    silentAudit
  );

  const manager = new ExtensionManager(
    [engine.asExtension()],
    25
  );

  const registry = new ToolRegistry([
    manager.wrapTool({
      ...multiplyTool,

      async execute(args) {
        executed = true;
        return multiplyTool.execute(args);
      }
    }, "test-session")
  ]);

  const startedAt = Date.now();

  await assert.rejects(
    () => registry.execute({
      id: "approval_1",
      name: "multiply",
      arguments: { a: 2, b: 3 }
    })
  );

  assert.ok(Date.now() - startedAt >= 15);
  assert.equal(executed, false);
});

test("Invalid permission rule is rejected", () => {
  const rules = {
    multiply: "sometimes"
  } as unknown as Record<
    string,
    PermissionDecision
  >;

  assert.throws(
    () => new PermissionEngine(rules),
    /Invalid permission rule/
  );
});

test("MCP tool catalog size is limited", async () => {
  const huge: ApprovedMcpTool = {
    remoteName: "calculate_mean",
    description: "Mean",

    parameters: {
      type: "object",
      description: "x".repeat(
        MCP_LIMITS.maxCatalogBytes
      )
    }
  };

  const mcp = new McpConnection(
    mcpConfig("catalog", [huge])
  );

  try {
    await mcp.connect();

    await assert.rejects(
      () => mcp.getTools(),
      /MCP tool catalog exceeds size limit/
    );

  } finally {
    await mcp.close();
  }
});
