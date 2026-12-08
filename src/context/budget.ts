
import type { ContextConfig } from "./types.js";

export class ContextOverflowError extends Error {
  constructor(
    public readonly required: number,
    public readonly available: number
  ) {
    super(
      `Context budget exceeded: ` +
      `required=${required}, available=${available}`
    );

    this.name = "ContextOverflowError";
  }
}

export class TokenBudget {
  readonly inputBudget: number;

  constructor(config: ContextConfig) {
    const values = [
      config.contextWindow,
      config.reservedOutputTokens,
      config.safetyMargin
    ];

    if (
      values.some(
        value =>
          !Number.isSafeInteger(value) ||
          value < 0
      )
    ) {
      throw new Error("Invalid context configuration");
    }

    this.inputBudget =
      config.contextWindow -
      config.reservedOutputTokens -
      config.safetyMargin;

    if (this.inputBudget <= 0) {
      throw new Error("Invalid input token budget");
    }
  }

  ensureFits(required: number): void {
    if (required > this.inputBudget) {
      throw new ContextOverflowError(
        required,
        this.inputBudget
      );
    }
  }
}
