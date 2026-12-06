
import { Agent } from "./agent/agent.js";

import {
  OpenAICompatibleProvider
} from "./ai/providers/openai-compatible.js";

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

const agent = new Agent(provider);

const unsubscribe = agent.events.subscribe(event => {
  switch (event.type) {
    case "model_start":
      console.log(`Calling ${event.model}...`);
      break;

    case "text_delta":
      process.stdout.write(event.text);
      break;

    case "model_end":
      console.log();
      break;

    case "agent_error":
      console.error(event.message);
      break;

    case "agent_end":
      console.log(
        `Finished in ${event.durationMs}ms`
      );
      break;
  }
});

try {
  await agent.run(
    "请用三句话解释什么是 AI Agent。"
  );
} finally {
  unsubscribe();
}
