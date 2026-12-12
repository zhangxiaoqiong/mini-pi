export type Phase = "connecting" | "running" | "cancelling";

export function createControl(
  cancel: () => Promise<boolean>,
  update: (phase: Phase, warning?: string) => void
) {
  let accepted = false;
  let requested = false;
  let pending = false;
  let terminal = false;

  async function flush(): Promise<void> {
    if (!accepted || !requested || pending || terminal) return;
    pending = true;
    try {
      if (await cancel()) return;
    } catch {
      // A failed cancellation must leave the response stream open.
    }
    if (terminal) return;
    pending = false;
    requested = false;
    update("running", "Stop was not confirmed. You can retry.");
  }

  return {
    accept() {
      if (terminal) return;
      accepted = true;
      if (!requested) update("running");
      void flush();
    },
    stop() {
      if (terminal || requested) return;
      requested = true;
      update("cancelling");
      void flush();
    },
    finish() {
      terminal = true;
    }
  };
}
