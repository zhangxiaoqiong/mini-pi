
import type {
  Extension,
  ToolHookContext
} from "../extensions/types.js";

export type PermissionDecision =
  | "allow"
  | "deny"
  | "ask";

export type ApprovalHandler = (
  context: ToolHookContext
) => Promise<boolean>;

export interface PermissionAuditEvent {
  type: "permission_denied";
  sessionId: string;
  tool: string;
  decision: "deny";
  timestamp: number;
}

export type PermissionAuditLogger = (
  event: PermissionAuditEvent
) => void;

const defaultAuditLogger: PermissionAuditLogger =
  event => console.warn(JSON.stringify(event));

export class PermissionDeniedError extends Error {
  constructor(tool: string) {
    super(`Permission denied: ${tool}`);
    this.name = "PermissionDeniedError";
  }
}

export class PermissionEngine {
  private readonly rules =
    new Map<string, PermissionDecision>();

  constructor(
    rules: Record<string, PermissionDecision>,

    private readonly approve?: ApprovalHandler,

    private readonly audit: PermissionAuditLogger =
      defaultAuditLogger
  ) {
    for (const [name, decision] of Object.entries(rules)) {
      if (
        decision !== "allow" &&
        decision !== "deny" &&
        decision !== "ask"
      ) {
        throw new Error(
          `Invalid permission rule: ${name}`
        );
      }

      this.rules.set(name, decision);
    }
  }

  decision(name: string): PermissionDecision {
    return this.rules.get(name) ?? "deny";
  }

  private deny(
    context: ToolHookContext
  ): never {
    this.audit({
      type: "permission_denied",
      sessionId: context.sessionId,
      tool: context.name,
      decision: "deny",
      timestamp: Date.now()
    });

    throw new PermissionDeniedError(
      context.name
    );
  }

  async authorize(
    context: ToolHookContext
  ): Promise<void> {
    context.signal?.throwIfAborted();

    const decision = this.decision(
      context.name
    );

    if (decision === "allow") {
      return;
    }

    // Anything that is not an explicitly allowed
    // or explicitly asked decision is denied,
    // including unexpected runtime values.
    if (decision !== "ask") {
      this.deny(context);
    }

    const approve = this.approve;

    if (!approve) {
      this.deny(context);
    }

    const approved = await approve({
      ...context,
      args: structuredClone(context.args)
    });

    context.signal?.throwIfAborted();

    if (approved !== true) {
      this.deny(context);
    }
  }

  asExtension(): Extension {
    return {
      name: "permission-policy",

      hooks: {
        beforeToolCall:
          context => this.authorize(context)
      }
    };
  }
}
