
import type { Agent } from "./agent.js";

export class SessionManager {
  private readonly sessions =
    new Map<string, Agent>();

  constructor(
    private readonly createAgent: () => Agent
  ) {}

  create(): Agent {
    const agent = this.createAgent();

    this.sessions.set(
      agent.sessionId,
      agent
    );

    return agent;
  }

  get(sessionId: string): Agent {
    const agent = this.sessions.get(sessionId);

    if (!agent) {
      throw new Error("Session not found");
    }

    return agent;
  }

  remove(sessionId: string): boolean {
    const agent = this.get(sessionId);

    if (agent.isRunning) {
      throw new Error("Session is running");
    }

    return this.sessions.delete(sessionId);
  }
}
