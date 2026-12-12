import type { AgentEvent } from "../../../dist/web-api.js";
import type { NetworkEvent } from "../lib/protocol";

export function adaptAgentEvent(event: AgentEvent, runId: string): NetworkEvent | null {
  switch (event.type) {
    case "text_delta":
      return { type: event.type, runId, text: event.text };
    case "tool_start":
      return {
        type: event.type, runId, toolCallId: event.toolCallId,
        name: event.name, arguments: event.arguments
      };
    case "tool_end":
      return {
        type: event.type, runId, toolCallId: event.toolCallId,
        result: event.isError ? "Tool failed or permission denied." : event.content,
        isError: event.isError
      };
    default:
      return null;
  }
}
