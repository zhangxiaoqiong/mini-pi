
export const HOOK_TIMEOUT_MS = 5000;

// Cooperative cancellation with a control-flow
// timeout: the race releases the Harness even if a
// hook ignores the signal, but that hook may still
// be running in the background. Control hooks must
// therefore be idempotent and honor `signal`.
export async function executeHook(
  hook: (signal: AbortSignal) =>
    void | Promise<void>,

  parent?: AbortSignal,

  timeoutMs: number = HOOK_TIMEOUT_MS
): Promise<void> {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new Error("Invalid hook timeout");
  }

  const timeout = AbortSignal.timeout(timeoutMs);

  const signal = parent
    ? AbortSignal.any([parent, timeout])
    : timeout;

  signal.throwIfAborted();

  let onAbort: (() => void) | undefined;

  const aborted = new Promise<never>(
    (_resolve, reject) => {
      onAbort = () => reject(signal.reason);

      signal.addEventListener(
        "abort",
        onAbort,
        { once: true }
      );
    }
  );

  try {
    await Promise.race([
      hook(signal),
      aborted
    ]);

  } finally {
    if (onAbort) {
      signal.removeEventListener(
        "abort",
        onAbort
      );
    }
  }

  signal.throwIfAborted();
}
