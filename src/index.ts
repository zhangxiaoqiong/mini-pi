
import { createInterface } from "node:readline/promises";

import { Agent } from "./agent/agent.js";

import {
  OpenAICompatibleProvider
} from "./ai/providers/openai-compatible.js";

import path from "node:path";

import { Workspace } from "./tools/workspace.js";

import { createReadTool } from "./tools/read.js";
import { createWriteTool } from "./tools/write.js";
import { createEditTool } from "./tools/edit.js";
import { createBashTool } from "./tools/bash.js";

import { multiplyTool } from "./tools/multiply.js";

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


const workspaceRoot = path.resolve(
  process.cwd(),
  "workspace"
);

const workspace = new Workspace(workspaceRoot);

const agent = new Agent(
  provider,
  [
    multiplyTool,
    createReadTool(workspace),
    createWriteTool(workspace),
    createEditTool(workspace),
    createBashTool(workspaceRoot)
  ],
  {
    maxTurns: 10,

    systemPrompt:
      "You are Mini Pi, a coding assistant. " +
      "Use tools to inspect and modify files. " +
      "All file paths are relative to the workspace. " +
      "Read existing files before editing. " +
      "Never claim an action succeeded " +
      "without a successful tool result."
  }
);


const unsubscribe = agent.events.subscribe(event => {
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

    case "agent_error":
      console.error(event.message);
      break;

    case "agent_end":
      console.log(
        `[Finished] ${event.durationMs}ms`
      );
      break;
  }
});

const rl = createInterface({
  input: process.stdin,
  output: process.stdout
});

rl.on("SIGINT", () => {
  if (agent.abort()) {
    console.log("\n[Abort requested]");
  } else if (!agent.isRunning) {
    rl.close();
  }
});

console.log("Mini Pi Chat");
console.log("Type /exit to quit.");

try {
  while (true) {
    const input = (
      await rl.question("\nYou > ")
    ).trim();

    if (input === "/exit") {
      break;
    }

    if (!input) {
      continue;
    }

    try {
      await agent.run(input);
    } catch (error) {
      if (agent.status !== "aborted") {
        console.error(error);
      }
    }
  }
} finally {
  rl.close();
  unsubscribe();
}
