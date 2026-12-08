
import type { Message } from "../ai/types.js";

import type {
  ToolDefinition
} from "../tools/types.js";

import type {
  ContextConfig,
  ContextResult
} from "./types.js";

import {
  ApproxTokenEstimator,
  type TokenEstimator
} from "./tokenizer.js";

import { TokenBudget } from "./budget.js";

export class ContextBuilder {
  private readonly budget: TokenBudget;

  constructor(
    config: ContextConfig,

    private readonly tokenizer: TokenEstimator =
      new ApproxTokenEstimator()
  ) {
    this.budget = new TokenBudget(config);
  }

  private count(messages: Message[]): number {
    return messages.reduce(
      (total, message) =>
        total + this.tokenizer.countMessage(message),
      0
    );
  }

  private groupHistory(
    messages: Message[]
  ): Message[][] {
    const groups: Message[][] = [];

    let current: Message[] = [];

    for (const message of messages) {
      if (
        message.role === "user" &&
        current.length > 0
      ) {
        groups.push(current);
        current = [];
      }

      current.push(message);
    }

    if (current.length > 0) {
      groups.push(current);
    }

    return groups;
  }

  build(
    messages: Message[],
    tools: ToolDefinition[],
    currentRunStart: number
  ): ContextResult {

    if (
      !Number.isInteger(currentRunStart) ||
      currentRunStart < 0 ||
      currentRunStart >= messages.length ||
      messages[currentRunStart]?.role !== "user"
    ) {
      throw new Error("Invalid current run boundary");
    }

    const previous = messages.slice(
      0,
      currentRunStart
    );

    const systemMessages = previous.filter(
      message => message.role === "system"
    );

    const history = previous.filter(
      message => message.role !== "system"
    );

    const currentRun = messages.slice(
      currentRunStart
    );

    const systemTokens = this.count(systemMessages);

    const toolTokens =
      this.tokenizer.countTools(tools);

    let historyTokens = this.count(currentRun);

    let usedTokens =
      systemTokens +
      toolTokens +
      historyTokens;

    // Mandatory context must fit the budget.
    this.budget.ensureFits(usedTokens);

    const groups = this.groupHistory(history);

    const selected: Message[][] = [];

    // Preserve the newest complete history groups.
    for (let i = groups.length - 1; i >= 0; i--) {
      const group = groups[i];

      const groupTokens = this.count(group);

      if (
        usedTokens + groupTokens >
        this.budget.inputBudget
      ) {
        break;
      }

      selected.unshift(group);

      usedTokens += groupTokens;
      historyTokens += groupTokens;
    }

    const result = [
      ...systemMessages,
      ...selected.flat(),
      ...currentRun
    ];

    return {
      messages: structuredClone(result),

      stats: {
        inputBudget: this.budget.inputBudget,
        estimatedInputTokens: usedTokens,

        systemTokens,
        toolTokens,
        historyTokens,

        totalMessages: messages.length,
        includedMessages: result.length,

        droppedMessages:
          messages.length - result.length,

        utilization:
          usedTokens / this.budget.inputBudget
      }
    };
  }
}
