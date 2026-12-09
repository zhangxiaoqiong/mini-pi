
import path from "node:path";

import type {
  Agent
} from "../agent/agent.js";

import type {
  AgentEventListener
} from "../agent/events.js";

import type {
  AssistantMessage
} from "../ai/types.js";

import type {
  ModelProvider
} from "../ai/provider.js";

import { SessionStore } from "../session/store.js";

import type {
  HarnessConfig
} from "./config.js";

import { AgentFactory } from "./agent-factory.js";
import { ResourceLoader } from "./resource-loader.js";

import {
  buildSystemPrompt
} from "./prompt-builder.js";

export class AgentHarness {
  private readonly store: SessionStore;
  private readonly factory: AgentFactory;
  private readonly loader: ResourceLoader;

  private agent?: Agent;

  private busy = false;
  private disposed = false;
  private persistenceFailed = false;

  private unsubscribe?: () => void;

  private readonly listeners =
    new Set<AgentEventListener>();

  constructor(
    provider: ModelProvider,
    private readonly config: HarnessConfig
  ) {
    this.store = new SessionStore(
      path.join(config.dataDir, "sessions")
    );

    this.factory = new AgentFactory(
      provider,
      config
    );

    this.loader = new ResourceLoader(
      config.projectRoot
    );
  }

  private ensureAvailable(): void {
    if (this.disposed) {
      throw new Error("Harness is disposed");
    }

    if (this.busy) {
      throw new Error("Harness is busy");
    }
  }

  private async exclusive<T>(
    operation: () => Promise<T>
  ): Promise<T> {
    this.ensureAvailable();

    this.busy = true;

    try {
      return await operation();

    } finally {
      this.busy = false;
    }
  }

  private bindAgent(agent: Agent): void {
    this.unsubscribe?.();

    this.agent = agent;

    this.unsubscribe =
      agent.events.subscribe(event => {
        for (const listener of this.listeners) {
          try {
            listener(event);

          } catch (error) {
            // Observer errors must not break a run.
            console.error(
              "[Harness listener error]",
              error
            );
          }
        }
      });

    this.persistenceFailed = false;
  }

  async newSession(): Promise<string> {
    return this.exclusive(async () => {
      const resources =
        this.config.loadProjectInstructions
          ? await this.loader.load()
          : [];

      const prompt = buildSystemPrompt(
        this.config.systemPrompt,
        resources
      );

      const session =
        await this.store.create(prompt);

      const agent =
        await this.factory.create(session);

      this.bindAgent(agent);

      return agent.sessionId;
    });
  }

  async resume(
    sessionId: string
  ): Promise<void> {
    await this.exclusive(async () => {
      const session =
        await this.store.load(sessionId);

      const agent =
        await this.factory.create(session);

      this.bindAgent(agent);
    });
  }

  async listSessions(): Promise<string[]> {
    return this.store.list();
  }

  async recover(sessionId: string) {
    return this.exclusive(async () => {
      if (this.agent?.sessionId === sessionId) {
        throw new Error(
          "Switch sessions before recovery"
        );
      }

      return this.store.recover(sessionId);
    });
  }

  async run(
    prompt: string
  ): Promise<AssistantMessage> {
    return this.exclusive(async () => {
      const agent = this.agent;

      if (!agent) {
        throw new Error("No active session");
      }

      if (this.persistenceFailed) {
        throw new Error(
          "Session persistence failed; reload before running"
        );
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
        const result = await agent.run(prompt);

        const messages = agent
          .getMessages()
          .slice(startIndex);

        try {
          await this.store.appendRun(
            agent.sessionId,
            startIndex,
            messages,
            runId
          );

        } catch (error) {
          this.persistenceFailed = true;
          throw error;
        }

        return result;

      } finally {
        stopTracking();
      }
    });
  }

  subscribe(
    listener: AgentEventListener
  ): () => void {
    if (this.disposed) {
      throw new Error("Harness is disposed");
    }

    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  abort(): boolean {
    return this.agent?.abort() ?? false;
  }

  steer(prompt: string): void {
    if (!this.agent) {
      throw new Error("No active session");
    }

    this.agent.steer(prompt);
  }

  get sessionId(): string | undefined {
    return this.agent?.sessionId;
  }

  get status() {
    return this.agent?.status ?? "idle";
  }

  get isBusy(): boolean {
    return this.busy;
  }

  dispose(): void {
    this.ensureAvailable();

    this.unsubscribe?.();
    this.unsubscribe = undefined;

    this.listeners.clear();

    this.agent = undefined;
    this.disposed = true;
  }
}
