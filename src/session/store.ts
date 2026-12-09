
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  mkdir,
  writeFile,
  readFile,
  appendFile,
  readdir
} from "node:fs/promises";

import type {
  Message,
  SystemMessage
} from "../ai/types.js";

import type {
  SessionHeader,
  SessionData,
  RunRecord
} from "./types.js";

export class SessionStore {
  constructor(
    private readonly root: string
  ) {}

  private filePath(sessionId: string): string {
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)
    ) {
      throw new Error("Invalid session ID");
    }

    return path.join(
      this.root,
      `${sessionId}.jsonl`
    );
  }

  async create(
    systemPrompt: string
  ): Promise<SessionData> {
    await mkdir(this.root, {
      recursive: true,
      mode: 0o700
    });

    const systemMessage: SystemMessage = {
      role: "system",
      content: systemPrompt
    };

    const header: SessionHeader = {
      type: "session",
      version: 1,
      sessionId: randomUUID(),
      createdAt: new Date().toISOString(),
      systemMessage
    };

    await writeFile(
      this.filePath(header.sessionId),

      JSON.stringify(header) + "\n",

      {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600
      }
    );

    return {
      header,
      messages: [systemMessage],
      runs: []
    };
  }

  async appendRun(
    sessionId: string,
    startIndex: number,
    messages: Message[],
    runId: string = randomUUID()
  ): Promise<void> {

    const current = await this.load(sessionId);

    if (current.messages.length !== startIndex) {
      throw new Error(
        "Session message index mismatch"
      );
    }

    if (
      current.runs.some(
        run => run.runId === runId
      )
    ) {
      throw new Error("Duplicate run ID");
    }

    this.validateRun(messages);

    const record: RunRecord = {
      type: "run",
      runId,
      createdAt: new Date().toISOString(),
      startIndex,
      messages
    };

    await appendFile(
      this.filePath(sessionId),
      JSON.stringify(record) + "\n",
      "utf8"
    );
  }

  private validateRun(messages: Message[]): void {
    if (
      !Array.isArray(messages) ||
      messages[0]?.role !== "user" ||
      messages.at(-1)?.role !== "assistant"
    ) {
      throw new Error("Incomplete session run");
    }

    const last = messages.at(-1);

    if (
      last?.role === "assistant" &&
      last.toolCalls?.length
    ) {
      throw new Error("Unfinished tool calls");
    }

    const pending = new Set<string>();

    for (const message of messages) {
      if (
        !message ||
        typeof message.content !== "string" ||
        !["user", "assistant", "tool"]
          .includes(message.role)
      ) {
        throw new Error("Invalid session message");
      }

      if (message.role === "tool") {
        if (!pending.delete(message.toolCallId)) {
          throw new Error("Unexpected tool result");
        }

        continue;
      }

      if (pending.size > 0) {
        throw new Error("Missing tool results");
      }

      if (message.role === "assistant") {
        for (const call of message.toolCalls ?? []) {
          if (!call.id || pending.has(call.id)) {
            throw new Error("Invalid tool call ID");
          }

          pending.add(call.id);
        }
      }
    }

    if (pending.size > 0) {
      throw new Error("Unfinished tool calls");
    }
  }

  async load(
    sessionId: string
  ): Promise<SessionData> {

    const content = await readFile(
      this.filePath(sessionId),
      "utf8"
    );

    if (!content.endsWith("\n")) {
      throw new Error(
        "Session file contains an incomplete record"
      );
    }

    const lines = content
      .split("\n")
      .filter(line => line.trim().length > 0);

    const first = lines.shift();

    if (!first) {
      throw new Error("Empty session file");
    }

    const header =
      JSON.parse(first) as SessionHeader;

    if (
      header.type !== "session" ||
      header.version !== 1 ||
      header.sessionId !== sessionId ||
      header.systemMessage?.role !== "system" ||
      typeof header.systemMessage.content !== "string"
    ) {
      throw new Error("Invalid session header");
    }

    const messages: Message[] = [
      header.systemMessage
    ];

    const runs: RunRecord[] = [];
    const runIds = new Set<string>();

    for (const line of lines) {
      const record =
        JSON.parse(line) as RunRecord;

      if (
        record.type !== "run" ||
        record.startIndex !== messages.length ||
        typeof record.runId !== "string" ||
        !record.runId ||
        runIds.has(record.runId)
      ) {
        throw new Error("Invalid session record");
      }

      this.validateRun(record.messages);

      runIds.add(record.runId);

      messages.push(...record.messages);
      runs.push(record);
    }

    return {
      header,
      messages,
      runs
    };
  }

  async list(): Promise<string[]> {
    await mkdir(this.root, {
      recursive: true,
      mode: 0o700
    });

    const files = await readdir(this.root, {
      withFileTypes: true
    });

    return files
      .filter(file =>
        file.isFile() &&
        file.name.endsWith(".jsonl")
      )
      .map(file => file.name.slice(0, -6))
      .sort();
  }
}
