
import { createInterface } from "node:readline/promises";

import { Agent } from "./agent/agent.js";

import {
  OpenAICompatibleProvider
} from "./ai/providers/openai-compatible.js";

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

const agent = new Agent(
  provider,
  [multiplyTool],
  {
    maxTurns: 10,
    systemPrompt:
      "You are Mini Pi. " +
      "Use tools when necessary. " +
      "For multi-step calculations, " +
      "use tool results in subsequent steps."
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
    } catch {
      // Error already reported through EventBus.
    }
  }
} finally {
  rl.close();
  unsubscribe();
}
