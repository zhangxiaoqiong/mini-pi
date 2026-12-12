interface ManagedHarness {
  abort(): boolean;
  dispose(): void;
}

interface Reservation<H> {
  id: string;
  cancelled: boolean;
  harness?: H;
}

export class RunManager<H extends ManagedHarness> {
  private current?: H;
  private active?: Reservation<H>;
  private faulted = false;
  private resetting = false;

  constructor(private readonly factory: () => Promise<H>) {}

  reserve(id: string): Reservation<H> | "busy" | "faulted" {
    if (this.active || this.resetting) return "busy";
    if (this.faulted) return "faulted";
    return this.active = { id, cancelled: false };
  }

  // Only the reservation owner initializes the session.
  async prepare(run: Reservation<H>): Promise<H> {
    if (run !== this.active) throw new Error("Invalid reservation");
    this.current ??= await this.factory();
    return run.harness = this.current;
  }

  abort(id: string): boolean {
    const run = this.active;
    if (!run || run.id !== id) return false;
    if (!run.cancelled) {
      run.cancelled = true;
      run.harness?.abort();
    }
    return true;
  }

  disconnect(run: Reservation<H>): void {
    if (this.active === run) this.abort(run.id);
  }

  markFaulted(run: Reservation<H>): void {
    if (this.active === run) this.faulted = true;
  }

  release(run: Reservation<H>): void {
    if (this.active === run) this.active = undefined;
  }

  async reset(): Promise<boolean> {
    if (this.active || this.resetting) return false;
    this.resetting = true;
    try {
      // Keep the old session intact if replacement initialization fails.
      const next = await this.factory();
      this.current?.dispose();
      this.current = next;
      this.faulted = false;
      return true;
    } finally {
      this.resetting = false;
    }
  }
}
