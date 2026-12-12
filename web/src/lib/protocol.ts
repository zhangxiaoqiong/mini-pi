import { z } from "zod";

export const limits = {
  chat: 64 * 1024,
  control: 4096,
  prompt: 16 * 1024,
  frame: 1024 * 1024,
  queue: 2 * 1024 * 1024
} as const;

export const requestId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const base = z.object({ runId: requestId }).strict();
const toolCallId = z.string().min(1);

export const failures = {
  INITIALIZATION_FAILED: "Could not initialize the agent. Check server configuration.",
  EXECUTION_FAILED: "Agent execution failed.",
  PERSISTENCE_FAILED: "Session save failed. Output may be incomplete. Start a new session to continue."
};

export const networkEvent = z.discriminatedUnion("type", [
  base.extend({ type: z.literal("run_accepted") }),
  base.extend({ type: z.literal("text_delta"), text: z.string() }),
  base.extend({
    type: z.literal("tool_start"), toolCallId,
    name: z.string().min(1), arguments: z.record(z.unknown())
  }),
  base.extend({
    type: z.literal("tool_end"), toolCallId,
    result: z.string(), isError: z.boolean()
  }),
  base.extend({
    type: z.literal("run_end"),
    status: z.enum(["completed", "aborted", "failed"]),
    errorCode: z.enum(["INITIALIZATION_FAILED", "EXECUTION_FAILED", "PERSISTENCE_FAILED"]).optional()
  })
]).refine(event => event.type !== "run_end" ||
  (event.status === "failed") === Boolean(event.errorCode));

export type NetworkEvent = z.infer<typeof networkEvent>;
