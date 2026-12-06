
import type { Message } from "./ai/types.js";

const messages: Message[] = [
  {
    role: "system",
    content: "You are Mini Pi."
  },
  {
    role: "user",
    content: "Read README.md"
  },
  {
    role: "assistant",
    content: "",
    toolCalls: [
      {
        id: "call_001",
        name: "read",
        arguments: {
          path: "README.md"
        }
      }
    ]
  },
  {
    role: "tool",
    toolCallId: "call_001",
    content: "# Mini Pi",
    isError: false
  },
  {
    role: "assistant",
    content: "Mini Pi is an AI Agent harness."
  }
];

console.log(JSON.stringify(messages, null, 2));

// Verify type narrowing.
for (const message of messages) {
  if (message.role === "assistant") {
    console.log("Tool calls:", message.toolCalls ?? []);
  }

  if (message.role === "tool") {
    console.log("Tool call ID:", message.toolCallId);
  }
}
