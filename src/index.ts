
import path from "node:path";

import {
  createInterface
} from "node:readline/promises";

import {
  OpenAICompatibleProvider
} from "./ai/providers/openai-compatible.js";

import {
  AgentHarness
} from "./harness/harness.js";

import {
  createHarnessConfig
} from "./harness/config.js";

import {
  createAuditExtension
} from "./extensions/audit.js";

import {
  createDelegationExtension
} from "./extensions/delegation.js";

import {
  McpConnection
} from "./mcp/client.js";

import {
  PermissionEngine
} from "./security/permissions.js";

import type {
  AgentEvent
} from "./agent/events.js";

const apiKey = process.env.LLM_API_KEY;
const baseURL = process.env.LLM_BASE_URL;
const model = process.env.LLM_MODEL;

if (!apiKey || !baseURL || !model) {
  throw new Error("Missing LLM configuration");
}

const provider = new OpenAICompatibleProvider({
  apiKey,
  baseURL,
  model
});

const config = createHarnessConfig();

const mcp = new McpConnection({
  id: "stats",

  command: process.execPath,

  args: [
    path.join(
      config.projectRoot,
      "dist",
      "mcp",
      "demo-server.js"
    )
  ],

  cwd: config.projectRoot,

  allowedTools: [{
    remoteName: "calculate_mean",

    description:
      "Calculate the arithmetic mean of numbers.",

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
  }]
});

const permissions = new PermissionEngine({
  multiply: "allow",
  read: "allow",
  write: "allow",
  edit: "allow",

  bash: "allow",

  read_artifact: "allow",
  load_skill: "allow",

  delegate_tasks: "allow",

  mcp_stats_calculate_mean: "allow"
});

function handleEvent(event: AgentEvent): void {
  switch (event.type) {
    case "model_start":
      console.log(`\n[Model] ${event.model}`);
      break;

    case "text_delta":
      process.stdout.write(event.text);
      break;

    case "model_end":
      console.log();
      break;

    case "tool_start":
      console.log(
        `[Tool] ${event.name}`,
        JSON.stringify(event.arguments)
      );
      break;

    case "tool_end":
      console.log(
        `[Tool Result] ${event.content}`
      );
      break;

    case "turn_start":
      console.log(
        `\n[Turn ${event.turn}/${event.maxTurns}]`
      );
      break;

    case "turn_end":
      console.log(
        `[Turn End] ${event.status}, ` +
        `${event.durationMs}ms`
      );
      break;

    case "state_change":
      console.log(
        `[State][${event.runId.slice(0, 8)}] ` +
        `${event.from} -> ${event.to}`
      );
      break;

    case "agent_aborted":
      console.log("\n[Agent cancelled]");
      break;

    case "steering_applied":
      console.log(
        `[Steering] Applied ${event.count} messages`
      );
      break;

    case "context_built": {
      const stats = event.stats;

      console.log(
        `[Context] ` +
        `~${stats.estimatedInputTokens}/` +
        `${stats.inputBudget} tokens, ` +
        `${(stats.utilization * 100).toFixed(1)}%, ` +
        `messages=${stats.includedMessages}/` +
        `${stats.totalMessages}, ` +
        `dropped=${stats.droppedMessages}`
      );

      break;
    }

    case "context_compacted":
      console.log(
        `[Compaction] context compressed to ` +
        `~${event.estimatedTokens} tokens`
      );
      break;

    case "agent_error":
      console.error(event.message);
      break;

    case "agent_end":
      console.log(
        `[Finished] ${event.durationMs}ms`
      );
      break;
  }
}

type CliInterface = ReturnType<
  typeof createInterface
>;

let harness: AgentHarness | undefined;
let cli: CliInterface | undefined;
let unsubscribe: (() => void) | undefined;

let starting = true;
let exiting = false;
let lastInterrupt = 0;

function forceExit(): never {
  console.error(
    "\n[Forced exit] Session may be incomplete."
  );

  mcp.forceKill();

  process.exit(130);
}

function handleInterrupt(): void {
  const now = Date.now();

  if (starting) {
    if (now - lastInterrupt < 2000) {
      forceExit();
    }

    lastInterrupt = now;
    exiting = true;

    void mcp.close().catch(() => {});

    console.log(
      "\n[Cancellation requested] " +
      "Press Ctrl+C again to force exit."
    );

    return;
  }

  if (harness?.isBusy) {
    if (now - lastInterrupt < 2000) {
      forceExit();
    }

    lastInterrupt = now;

    harness.abort();

    console.log(
      "\n[Cancellation requested] " +
      "Press Ctrl+C again to force exit."
    );

    return;
  }

  lastInterrupt = 0;
  exiting = true;
  cli?.close();
}

function handleTermination(): void {
  exiting = true;
  harness?.abort();

  if (starting) {
    void mcp.close().catch(() => {});
  }

  cli?.close();

  const timer = setTimeout(() => {
    console.error(
      "\n[Forced exit] Shutdown timed out."
    );

    mcp.forceKill();

    process.exit(143);
  }, 15000);

  timer.unref();
}

async function main(): Promise<void> {
  const onExit = () => mcp.forceKill();

  process.on("SIGINT", handleInterrupt);
  process.on("SIGTERM", handleTermination);
  process.once("exit", onExit);

  try {
    await mcp.connect();

    const mcpTools = await mcp.getTools();

    const agentHarness = new AgentHarness(
      provider,
      config,
      [
        createAuditExtension(),

        permissions.asExtension(),

        {
          name: "statistics-mcp",
          tools: mcpTools
        },

        createDelegationExtension(provider)
      ]
    );

    harness = agentHarness;

    unsubscribe =
      agentHarness.subscribe(handleEvent);

    await agentHarness.newSession();

    const cliInterface = createInterface({
      input: process.stdin,
      output: process.stdout
    });

    cli = cliInterface;

    // Readline consumes Ctrl+C once it owns the
    // terminal, so move SIGINT handling from the
    // process to the interface at this point.
    cliInterface.on("SIGINT", handleInterrupt);
    process.removeListener("SIGINT", handleInterrupt);

    starting = false;

    console.log("Mini Pi Harness");

    console.log(
      `[Session] ${agentHarness.sessionId}`
    );

    console.log(
      "Commands: /new, /sessions, /resume <id>, " +
      "/recover <id>, /exit"
    );

    while (!exiting) {
      let input: string;

      try {
        input = (
          await cliInterface.question("\nYou > ")
        ).trim();

      } catch (error) {
        if (exiting) break;
        throw error;
      }

      if (!input) continue;

      if (input === "/exit") {
        break;
      }

      try {
        if (input === "/new") {
          const id =
            await agentHarness.newSession();

          console.log(`[Session] ${id}`);

        } else if (input === "/sessions") {
          const sessions =
            await agentHarness.listSessions();

          for (const id of sessions) {
            console.log(
              `${id === agentHarness.sessionId ? "*" : " "} ${id}`
            );
          }

        } else if (input.startsWith("/resume ")) {
          await agentHarness.resume(
            input.slice(8).trim()
          );

          console.log(
            `[Session] ${agentHarness.sessionId}`
          );

        } else if (input.startsWith("/recover ")) {
          const result =
            await agentHarness.recover(
              input.slice(9).trim()
            );

          console.log("[Recovery]", result);

        } else if (input.startsWith("/")) {
          console.log("Unknown command");

        } else {
          // Run errors are handled separately: only
          // an abort of THIS run stays quiet.
          try {
            await agentHarness.run(input);

            console.log("[Session Saved]");

          } catch (error) {
            if (
              !agentHarness.lastRunAborted &&
              agentHarness.status !== "aborted"
            ) {
              console.error(error);
            }

          } finally {
            lastInterrupt = 0;
          }
        }

      } catch (error) {
        console.error("[Session Error]", error);
      }
    }

  } catch (error) {
    if (!exiting) {
      throw error;
    }

  } finally {
    starting = false;

    try {
      cli?.close();
    } catch {
      // The interface may already be closed.
    }

    unsubscribe?.();

    try {
      harness?.dispose();
    } catch (error) {
      console.error("[Harness] Dispose failed", error);
    }

    try {
      await mcp.close();
    } catch (error) {
      console.error("[MCP] Close failed", error);
    }

    // Keep signal and exit handlers registered while
    // MCP is shutting down, so an interruption can
    // still reach the synchronous exit fallback.
    process.removeListener("SIGINT", handleInterrupt);
    process.removeListener("SIGTERM", handleTermination);
    process.removeListener("exit", onExit);
  }
}

await main();
