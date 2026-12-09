
import type {
  Message,
  SystemMessage
} from "../ai/types.js";

export interface SessionHeader {
  type: "session";
  version: 1;

  sessionId: string;
  createdAt: string;

  systemMessage: SystemMessage;
}

export interface RunRecord {
  type: "run";

  runId: string;
  createdAt: string;

  startIndex: number;

  messages: Message[];
}

export type SessionRecord =
  | SessionHeader
  | RunRecord;

export interface SessionData {
  header: SessionHeader;
  messages: Message[];
  runs: RunRecord[];
}
