
import type { Message } from "../ai/types.js";

import type {
  ToolDefinition
} from "../tools/types.js";

export interface TokenEstimator {
  countText(text: string): number;

  countMessage(message: Message): number;

  countTools(tools: ToolDefinition[]): number;
}

export class ApproxTokenEstimator
  implements TokenEstimator {

  countText(text: string): number {
    const bytes = Buffer.byteLength(text, "utf8");

    return Math.ceil(bytes / 2);
  }

  countMessage(message: Message): number {
    return this.countText(
      JSON.stringify(message)
    ) + 8;
  }

  countTools(tools: ToolDefinition[]): number {
    if (tools.length === 0) {
      return 0;
    }

    return this.countText(
      JSON.stringify(tools)
    ) + 16 * tools.length;
  }
}
