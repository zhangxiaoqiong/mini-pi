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
import { abortRun, agentStream, resetSession } from "@/lib/agent-client";
import { createControl, type Phase } from "@/lib/run-control";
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

  const controlRef = useRef<ReturnType<typeof createControl> | null>(null);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [warning, setWarning] = useState<string>();
  const [resetting, setResetting] = useState(false);
  const resetLock = useRef(false);
  const running = state.status === "running";

  useEffect(() => {
    return () => {
      controlRef.current?.finish();
      controllerRef.current?.abort();
    };
  }, []);

  async function reset() {
    if (controllerRef.current || resetLock.current) return;
    resetLock.current = true;
    setResetting(true);
    setWarning(undefined);
    try {
      await resetSession();
      dispatch({ type: "reset" });
      setInput("");
    } catch {
      setWarning("Could not start a new session. Check the server and retry.");
    } finally {
      resetLock.current = false;
      setResetting(false);
    }
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const prompt = input.trim();

    if (
      !prompt ||
      resetLock.current ||
      running ||
      controllerRef.current
    ) {
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;

    setInput("");

    const runId = createRunId();
    setPhase("connecting");
    setWarning(undefined);
    const control = createControl(() => abortRun(runId), (next, message) => {
      if (controllerRef.current !== controller) return;
      setPhase(next);
      setWarning(message);
    });
    controlRef.current = control;

    try {
      // runSession dispatches run_start before invoking the stream.
      // This keeps a pre-stream failure visible in the UI.
      await runSession({
        runId,
        prompt,
        signal: controller.signal,
        stream: (id, signal) => agentStream(prompt, id, signal, control.accept),
        dispatch(event) {
          if (event.type === "run_end") control.finish();
          dispatch(event);
        }
      });
    } finally {
      if (controllerRef.current === controller) {
        control.finish();
        controlRef.current = null;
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

        <button className="button" type="button" disabled={running || resetting}
          onClick={reset}>
          {resetting ? "Starting…" : "New session"}
        </button>
        <span className={`run-badge run-${state.status}`}>
          {running ? phase : STATUS_LABELS[state.status]}
        </span>
      </header>

      <section
        className="chat-panel"
        aria-label="Agent conversation"
      >
        <div className="messages" aria-live="polite">
          {state.messages.length === 0 ? (
            <div className="empty-state">
              <p className="eyebrow">Day 19</p>
              <h2>Watch the agent work.</h2>
              <p>
                Try “Multiply 37 by 41 using the multiply tool.”
                This local console shares one session across tabs.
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

        {warning ? <div role="alert" className="error-banner">{warning}</div> : null}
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
            placeholder="Ask Mini Pi…"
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
                  onClick={() => controlRef.current?.stop()}
                  disabled={phase === "cancelling"}
                >
                  Stop
                </button>
              ) : null}

              <button
                className="button button-send"
                type="submit"
                disabled={running || resetting || !input.trim()}
              >
                Send
              </button>
            </div>
          </div>
        </form>
      </section>

      <footer className="app-footer">
        <span>Live agent · write, edit and bash disabled</span>
        <span>Mini Pi / Day 19</span>
      </footer>
    </main>
  );
}
