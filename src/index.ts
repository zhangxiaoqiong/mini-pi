
import { Agent } from "./agent/agent.js";

const agent = new Agent();

// Subscriber 1: CLI.
const unsubscribeUI = agent.events.subscribe(event => {
  switch (event.type) {
    case "agent_start":
      console.log(`Task: ${event.prompt}`);
      break;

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
        `Agent finished in ${event.durationMs}ms`
      );
      break;
  }
});

// Subscriber 2: Logger.
const eventLogs: string[] = [];

const unsubscribeLogger = agent.events.subscribe(event => {
  eventLogs.push(event.type);
});

try {
  await agent.run("分析项目结构");

  console.log("\n--- Event Logs ---");
  console.log(eventLogs);

  console.log("\n--- Message History ---");
  console.log(
    JSON.stringify(agent.getMessages(), null, 2)
  );

} finally {
  unsubscribeUI();
  unsubscribeLogger();
}
