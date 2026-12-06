
export class MaxTurnsExceededError extends Error {
  constructor(public readonly maxTurns: number) {
    super(`Agent exceeded maximum turns: ${maxTurns}`);

    this.name = "MaxTurnsExceededError";
  }
}

export class AgentBusyError extends Error {
  constructor() {
    super("Agent is already running");

    this.name = "AgentBusyError";
  }
}
