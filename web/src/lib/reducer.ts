import type {
  ChatMessage,
  ChatState,
  MessagePart,
  ToolExecution,
  UIEvent
} from "./types";

export const initialChatState: ChatState = {
  messages: [],
  tools: [],
  status: "idle",
  runId: null,
  error: null
};

function isActiveRun(
  state: ChatState,
  runId: string
): boolean {
  return state.status === "running" && state.runId === runId;
}

function assistantMessageId(runId: string): string {
  return `assistant-${runId}`;
}

function toolExecutionId(
  runId: string,
  toolCallId: string
): string {
  return `${runId}:${toolCallId}`;
}

/**
 * Pure reducer for the agent console.
 *
 * Invariants:
 * - events for a non-active run are ignored, which isolates late stream data;
 * - only one run may be active at a time;
 * - IDs are deterministic so the reducer is safe under React Strict Mode and
 *   easy to assert in tests;
 * - tool state lives only in `state.tools`; message parts keep references.
 */
export function chatReducer(
  state: ChatState,
  event: UIEvent | { type: "reset" }
): ChatState {
  switch (event.type) {
    case "reset":
      return initialChatState;
    case "run_start": {
      if (
        state.status === "running" ||
        state.messages.some(message =>
          message.runId === event.runId
        )
      ) {
        return state;
      }

      const userPart: MessagePart = {
        type: "text",
        id: `user-text-${event.runId}`,
        content: event.prompt
      };

      const userMessage: ChatMessage = {
        id: `user-${event.runId}`,
        runId: event.runId,
        role: "user",
        parts: [userPart]
      };

      const assistantMessage: ChatMessage = {
        id: assistantMessageId(event.runId),
        runId: event.runId,
        role: "assistant",
        parts: []
      };

      return {
        ...state,
        messages: [
          ...state.messages,
          userMessage,
          assistantMessage
        ],
        status: "running",
        runId: event.runId,
        error: null
      };
    }

    case "text_delta": {
      if (!isActiveRun(state, event.runId)) {
        return state;
      }

      const assistant = state.messages.find(
        message =>
          message.id === assistantMessageId(event.runId)
      );

      if (!assistant) {
        return state;
      }

      const parts = [...assistant.parts];
      const lastPart = parts[parts.length - 1];

      if (lastPart?.type === "text") {
        parts[parts.length - 1] = {
          ...lastPart,
          content: lastPart.content + event.text
        };
      } else {
        parts.push({
          type: "text",
          id: `text-${event.runId}-${parts.length}`,
          content: event.text
        });
      }

      return {
        ...state,
        messages: state.messages.map(message =>
          message.id === assistant.id
            ? { ...message, parts }
            : message
        )
      };
    }

    case "tool_start": {
      if (!isActiveRun(state, event.runId)) {
        return state;
      }

      const id = toolExecutionId(
        event.runId,
        event.toolCallId
      );

      // Streams may replay events after reconnect. Keep the first copy.
      if (state.tools.some(tool => tool.id === id)) {
        return state;
      }

      const assistant = state.messages.find(
        message =>
          message.id === assistantMessageId(event.runId)
      );

      if (!assistant) {
        return state;
      }

      const tool: ToolExecution = {
        id,
        runId: event.runId,
        toolCallId: event.toolCallId,
        name: event.name,
        arguments: event.arguments,
        status: "running"
      };

      const part: MessagePart = {
        type: "tool",
        id: `tool-part-${event.runId}-${event.toolCallId}`,
        toolCallId: event.toolCallId
      };

      return {
        ...state,
        tools: [...state.tools, tool],
        messages: state.messages.map(message =>
          message.id === assistant.id
            ? {
                ...message,
                parts: [...message.parts, part]
              }
            : message
        )
      };
    }

    case "tool_end": {
      if (!isActiveRun(state, event.runId)) {
        return state;
      }

      const id = toolExecutionId(
        event.runId,
        event.toolCallId
      );

      const index = state.tools.findIndex(
        tool => tool.id === id
      );

      if (index === -1) {
        return state;
      }

      const tool = state.tools[index];

      if (tool.status !== "running") {
        return state;
      }

      const tools = [...state.tools];

      tools[index] = {
        ...tool,
        status: event.isError ? "error" : "success",
        result: event.result
      };

      return { ...state, tools };
    }

    case "run_end": {
      if (
        state.status !== "running" ||
        state.runId !== event.runId
      ) {
        return state;
      }

      const cancelled = event.status === "aborted";

      const tools = state.tools.map(tool => {
        if (
          tool.runId !== event.runId ||
          tool.status !== "running"
        ) {
          return tool;
        }

        return {
          ...tool,
          status: cancelled
            ? ("cancelled" as const)
            : ("error" as const),
          result:
            tool.result ??
            (cancelled
              ? "Cancelled"
              : "Run ended before tool completed")
        };
      });

      return {
        ...state,
        tools,
        status: event.status,
        error: event.error ?? null
      };
    }
  }
}
