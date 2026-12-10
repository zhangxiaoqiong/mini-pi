
import { createInterface } from "node:readline/promises";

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

const harness = new AgentHarness(
  provider,
  config,
  [
    createAuditExtension()
  ]
);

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

const unsubscribe = harness.subscribe(handleEvent);

await harness.newSession();

const rl = createInterface({
  input: process.stdin,
  output: process.stdout
});

let exiting = false;
let lastInterrupt = 0;

rl.on("SIGINT", () => {
  const now = Date.now();

  if (harness.isBusy) {
    if (now - lastInterrupt < 2000) {
      console.error(
        "\n[Forced exit] Session may be incomplete."
      );

      process.exit(130);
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
  rl.close();
});

console.log("Mini Pi Harness");

console.log(
  `[Session] ${harness.sessionId}`
);

console.log(
  "Commands: /new, /sessions, /resume <id>, " +
  "/recover <id>, /exit"
);

try {
  while (!exiting) {
    let input: string;

    try {
      input = (
        await rl.question("\nYou > ")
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
        const id = await harness.newSession();

        console.log(`[Session] ${id}`);

      } else if (input === "/sessions") {
        const sessions =
          await harness.listSessions();

        for (const id of sessions) {
          console.log(
            `${id === harness.sessionId ? "*" : " "} ${id}`
          );
        }

      } else if (input.startsWith("/resume ")) {
        await harness.resume(
          input.slice(8).trim()
        );

        console.log(
          `[Session] ${harness.sessionId}`
        );

      } else if (input.startsWith("/recover ")) {
        const result = await harness.recover(
          input.slice(9).trim()
        );

        console.log("[Recovery]", result);

      } else if (input.startsWith("/")) {
        console.log("Unknown command");

      } else {
        // Run errors are handled separately: only an
        // abort of THIS run stays quiet. Command errors
        // below never depend on the agent's last status.
        try {
          await harness.run(input);

          console.log("[Session Saved]");

        } catch (error) {
          if (
            !harness.lastRunAborted &&
            harness.status !== "aborted"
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

} finally {
  rl.close();
  unsubscribe();
  harness.dispose();
}
