import type {
  ToolExecution,
  ToolStatus
} from "@/lib/types";

const STATUS_LABELS: Record<ToolStatus, string> = {
  running: "Running",
  success: "Completed",
  error: "Failed",
  cancelled: "Cancelled"
};

function truncate(
  value: string,
  maxLength = 600
): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength)}\n… (${value.length - maxLength} more characters)`;
}

function formatArguments(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value ?? null, null, 2);
  } catch {
    return String(value);
  }
}

export function ToolCard({
  tool
}: {
  tool: ToolExecution;
}) {
  return (
    <details
      className="tool-card"
      data-status={tool.status}
    >
      <summary className="tool-summary">
        <span className="tool-dot" aria-hidden="true" />
        <span className="tool-name">{tool.name}</span>
        <span className="tool-status">
          {STATUS_LABELS[tool.status]}
        </span>
      </summary>

      <div className="tool-detail">
        <div className="tool-block">
          <span className="tool-label">Arguments</span>
          <pre>{truncate(formatArguments(tool.arguments))}</pre>
        </div>

        {tool.result !== undefined ? (
          <div className="tool-block">
            <span className="tool-label">Result</span>
            <pre>{truncate(tool.result)}</pre>
          </div>
        ) : null}
      </div>
    </details>
  );
}
