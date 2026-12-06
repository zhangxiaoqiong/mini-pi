
import type {
  Message,
  AssistantMessage
} from "./types.js";

export interface ModelProvider {
  readonly model: string;

  complete(
    messages: Message[]
  ): Promise<AssistantMessage>;

  stream(
    messages: Message[]
  ): AsyncIterable<string>;
}
