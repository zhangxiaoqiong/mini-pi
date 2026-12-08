
export type AgentStatus =
  | "idle"
  | "thinking"
  | "executing"
  | "completed"
  | "failed";

const transitions: Record<
  AgentStatus,
  AgentStatus[]
> = {
  idle: ["thinking"],
  thinking: ["executing", "completed", "failed"],
  executing: ["thinking", "failed"],
  completed: ["thinking"],
  failed: ["thinking"]
};

export class AgentState {
  private current: AgentStatus = "idle";

  get status(): AgentStatus {
    return this.current;
  }

  get isRunning(): boolean {
    return (
      this.current === "thinking" ||
      this.current === "executing"
    );
  }

  transition(next: AgentStatus): void {
    if (!transitions[this.current].includes(next)) {
      throw new Error(
        `Invalid transition: ${this.current} -> ${next}`
      );
    }

    this.current = next;
  }
}
