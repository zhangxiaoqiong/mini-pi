
import type { Message } from "../ai/types.js";

export interface ContextConfig {
  contextWindow: number;
  reservedOutputTokens: number;
  safetyMargin: number;
}

export interface ContextStats {
  inputBudget: number;
  estimatedInputTokens: number;

  systemTokens: number;
  toolTokens: number;
  historyTokens: number;

  totalMessages: number;
  includedMessages: number;
  droppedMessages: number;

  utilization: number;
}

export interface ContextResult {
  messages: Message[];
  stats: ContextStats;
}
