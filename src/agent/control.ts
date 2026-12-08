
export class RunControl {
  private readonly controller =
    new AbortController();

  private steeringQueue: string[] = [];

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  abort(): void {
    this.controller.abort();
    this.steeringQueue = [];
  }

  steer(prompt: string): void {
    this.signal.throwIfAborted();

    if (!prompt.trim()) {
      throw new Error("Empty steering message");
    }

    this.steeringQueue.push(prompt);
  }

  drainSteering(): string[] {
    this.signal.throwIfAborted();

    const messages = this.steeringQueue;
    this.steeringQueue = [];

    return messages;
  }

  check(): void {
    this.signal.throwIfAborted();
  }
}
