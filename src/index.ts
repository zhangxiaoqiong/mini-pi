
import { createInterface } from "node:readline/promises";

import { mkdir } from "node:fs/promises";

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

import { ArtifactStore } from "./context/offload.js";
import { createArtifactTool } from "./tools/artifact.js";

import { SessionStore } from "./session/store.js";

import type {
  SessionData
} from "./session/types.js";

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


const systemPrompt =
  "You are Mini Pi, a coding assistant. " +
  "Use tools to inspect and modify files. " +
  "All file paths are relative to the workspace. " +
  "Read existing files before editing. " +
  "Never claim an action succeeded " +
  "without a successful tool result.";

const store = new SessionStore(
  path.resolve(
    process.cwd(),
    ".mini-pi",
    "sessions"
  )
);

async function createAgent(
  session: SessionData
): Promise<Agent> {

  const id = session.header.sessionId;

  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error("Invalid session ID");
  }

  const root = path.resolve(
    process.cwd(),
    ".mini-pi"
  );

  const workspaceRoot = path.join(
    root,
    "workspaces",
    id
  );

  await mkdir(workspaceRoot, {
    recursive: true,
    mode: 0o700
  });

  const workspace = new Workspace(
    workspaceRoot
  );

  const artifactStore = new ArtifactStore(
    path.join(root, "artifacts", id)
  );

  return new Agent(
    provider,
    [
      multiplyTool,
      createReadTool(workspace),
      createWriteTool(workspace),
      createEditTool(workspace),
      createBashTool(workspaceRoot),
      createArtifactTool(artifactStore)
    ],
    {
      maxTurns: 10,
      sessionId: id,
      initialMessages: session.messages,
      artifactStore
    }
  );
}

const initialSession = await store.create(
  systemPrompt
);

let agent = await createAgent(initialSession);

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

let unsubscribe =
  agent.events.subscribe(handleEvent);

async function switchSession(
  session: SessionData
): Promise<void> {
  const nextAgent = await createAgent(session);

  unsubscribe();

  agent = nextAgent;

  unsubscribe =
    agent.events.subscribe(handleEvent);

  console.log(
    `[Session] ${agent.sessionId}`
  );

  console.log(
    `[History] ${session.messages.length} messages`
  );
}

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

console.log(
  `[Session] ${agent.sessionId}`
);

console.log(
  "Commands: /new, /sessions, /resume <id>, " +
  "/recover <id>, /exit"
);

try {
  while (true) {
    const input = (
      await rl.question("\nYou > ")
    ).trim();

    if (!input) {
      continue;
    }

    if (input === "/exit") {
      break;
    }

    try {
      // Create a new session.
      if (input === "/new") {
        const session = await store.create(
          systemPrompt
        );

        await switchSession(session);
        continue;
      }

      // List saved sessions.
      if (input === "/sessions") {
        const sessions = await store.list();

        console.log("Saved sessions:");

        for (const id of sessions) {
          console.log(
            `${id === agent.sessionId ? "*" : " "} ${id}`
          );
        }

        continue;
      }

      // Resume an existing session.
      if (input.startsWith("/resume ")) {
        const sessionId = input
          .slice("/resume ".length)
          .trim();

        const session =
          await store.load(sessionId);

        await switchSession(session);
        continue;
      }

      // Recover a session with an incomplete tail.
      if (input.startsWith("/recover ")) {
        const id = input
          .slice("/recover ".length)
          .trim();

        if (id === agent.sessionId) {
          throw new Error(
            "Switch to another session before recovery"
          );
        }

        const result = await store.recover(id);

        console.log(
          "[Recovery]",
          JSON.stringify(result, null, 2)
        );

        continue;
      }

      if (input.startsWith("/")) {
        console.log("Unknown command");
        continue;
      }

    } catch (error) {
      console.error(
        "[Session Error]", error
      );

      continue;
    }

    const startIndex =
      agent.getMessages().length;

    let runId: string | undefined;

    const stopTracking =
      agent.events.subscribe(event => {
        if (event.type === "agent_start") {
          runId = event.runId;
        }
      });

    try {
      await agent.run(input);

    } catch (error) {
      if (agent.status !== "aborted") {
        console.error(error);
      }

      continue;

    } finally {
      stopTracking();
    }

    // Persist only successfully completed runs.
    const newMessages = agent
      .getMessages()
      .slice(startIndex);

    try {
      await store.appendRun(
        agent.sessionId,
        startIndex,
        newMessages,
        runId
      );

      console.log(
        `[Session Saved] +${newMessages.length} messages`
      );

    } catch (error) {
      console.error(
        "[Persistence Error]", error
      );

      console.error(
        "The session may be incomplete. " +
        "Stopping to avoid inconsistent history."
      );

      break;
    }
  }

} finally {
  rl.close();
  unsubscribe();
}
