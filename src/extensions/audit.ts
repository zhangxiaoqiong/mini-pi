
import type { Extension } from "./types.js";

export function createAuditExtension(
  log: (message: string) => void = console.log
): Extension {
  return {
    name: "audit",

    hooks: {
      beforeRun(context) {
        log(
          `[Audit] session=${context.sessionId} ` +
          "run started"
        );
      },

      afterRun(context, outcome) {
        log(
          `[Audit] session=${context.sessionId} ` +
          `run status=${outcome.status}`
        );
      },

      beforeToolCall(context) {
        log(
          `[Audit] tool=${context.name} requested`
        );
      },

      afterToolCall(context, outcome) {
        log(
          `[Audit] tool=${context.name} ` +
          `success=${outcome.success} ` +
          `duration=${outcome.durationMs}ms`
        );
      }
    }
  };
}
