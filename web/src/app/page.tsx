"use client";

import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent
} from "react";

import { ToolCard } from "@/components/tool-card";
import { mockAgentStream } from "@/lib/mock-agent";
import {
  chatReducer,
  initialChatState
} from "@/lib/reducer";
import { runSession } from "@/lib/run-session";
import type {
  ChatMessage,
  RunStatus,
  ToolExecution
} from "@/lib/types";

const STATUS_LABELS: Record<RunStatus, string> = {
  idle: "Ready",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  aborted: "Stopped"
};

function createRunId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return `run-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function MessageView({
  message,
  tools,
  running
}: {
  message: ChatMessage;
  tools: ToolExecution[];
  running: boolean;
}) {
  return (
    <article className={`message message-${message.role}`}>
      <div className="message-role">
        {message.role === "user" ? "You" : "Mini Pi"}
      </div>

      <div className="message-bubble">
        {message.parts.length === 0 &&
        message.role === "assistant" ? (
          running ? (
            <span className="typing" aria-label="Thinking">
              <span />
              <span />
              <span />
            </span>
          ) : (
            <span className="muted">No response.</span>
          )
        ) : null}

        {message.parts.map(part => {
          if (part.type === "text") {
            return (
              <p
                className="message-text"
                key={part.id}
              >
                {part.content}
              </p>
            );
          }

          const tool = tools.find(
            candidate =>
              candidate.id ===
              `${message.runId}:${part.toolCallId}`
          );

          return tool ? (
            <ToolCard key={part.id} tool={tool} />
          ) : null;
        })}
      </div>
    </article>
  );
}

export default function Home() {
  const [state, dispatch] = useReducer(
    chatReducer,
    initialChatState
  );

  const [input, setInput] = useState("");
  const controllerRef = useRef<AbortController | null>(
    null
  );

  const running = state.status === "running";

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  function stopRun() {
    controllerRef.current?.abort();
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const prompt = input.trim();

    if (
      !prompt ||
      running ||
      controllerRef.current
    ) {
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;

    setInput("");

    const runId = createRunId();

    try {
      // runSession dispatches run_start before invoking the stream.
      // This keeps a pre-stream failure visible in the UI.
      await runSession({
        runId,
        prompt,
        signal: controller.signal,
        stream: mockAgentStream,
        dispatch
      });
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    }
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>
  ) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    if (running || !input.trim()) {
      return;
    }

    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            MP
          </div>

          <div>
            <p className="eyebrow">Mini Pi</p>
            <h1>Agent Console</h1>
          </div>
        </div>

        <span className={`run-badge run-${state.status}`}>
          {STATUS_LABELS[state.status]}
        </span>
      </header>

      <section
        className="chat-panel"
        aria-label="Agent conversation"
      >
        <div className="messages" aria-live="polite">
          {state.messages.length === 0 ? (
            <div className="empty-state">
              <p className="eyebrow">Day 18</p>
              <h2>Watch the agent work.</h2>
              <p>
                This console streams a deterministic mock run.
                Text and tool calls become ordered message
                parts, so the execution trail stays visible.
              </p>
            </div>
          ) : null}

          {state.messages.map(message => (
            <MessageView
              key={message.id}
              message={message}
              tools={state.tools}
              running={running}
            />
          ))}
        </div>

        {state.error ? (
          <div className="error-banner" role="alert">
            {state.error}
          </div>
        ) : null}

        <form className="composer" onSubmit={submit}>
          <textarea
            className="composer-input"
            value={input}
            onChange={event =>
              setInput(event.target.value)
            }
            onKeyDown={handleKeyDown}
            placeholder="Ask Mini Pi to inspect or change the runtime..."
            rows={3}
            aria-label="Message"
            spellCheck={false}
          />

          <div className="composer-footer">
            <span className="composer-hint">
              Enter to send · Shift+Enter for a new line
            </span>

            <div className="composer-actions">
              {running ? (
                <button
                  className="button button-stop"
                  type="button"
                  onClick={stopRun}
                >
                  Stop
                </button>
              ) : null}

              <button
                className="button button-send"
                type="submit"
                disabled={running || !input.trim()}
              >
                Send
              </button>
            </div>
          </div>
        </form>
      </section>

      <footer className="app-footer">
        <span>Mock stream · no model or tool execution</span>
        <span>Mini Pi / Day 18</span>
      </footer>
    </main>
  );
}
