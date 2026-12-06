
import test from "node:test";
import assert from "node:assert/strict";

import { parseSSE } from "../src/ai/sse.js";

function createStream(
  chunks: Uint8Array[]
): ReadableStream<Uint8Array> {

  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      controller.close();
    }
  });
}

const encoder = new TextEncoder();

test("Parse SSE events", async () => {
  const stream = createStream([
    encoder.encode(
      "data: Hello\n\ndata: Mini Pi\n\n"
    )
  ]);

  const results: string[] = [];

  for await (const data of parseSSE(stream)) {
    results.push(data);
  }

  assert.deepEqual(
    results, ["Hello", "Mini Pi"]
  );
});

test("Handle fragmented SSE events", async () => {
  const stream = createStream([
    encoder.encode("data: Hel"),
    encoder.encode("lo\n\ndata: [DO"),
    encoder.encode("NE]\n\n")
  ]);

  const results: string[] = [];

  for await (const data of parseSSE(stream)) {
    results.push(data);
  }

  assert.deepEqual(
    results, ["Hello", "[DONE]"]
  );
});

test("Handle fragmented UTF-8 characters", async () => {
  const bytes = encoder.encode("data: 你好\n\n");

  const stream = createStream([
    bytes.slice(0, 7),
    bytes.slice(7)
  ]);

  const results: string[] = [];

  for await (const data of parseSSE(stream)) {
    results.push(data);
  }

  assert.deepEqual(results, ["你好"]);
});

test("Handle CRLF and multiline data", async () => {
  const stream = createStream([
    encoder.encode(
      ": heartbeat\r\ndata: Hello\r\ndata: Pi\r"
    ),
    encoder.encode("\n\r\n")
  ]);

  const results: string[] = [];

  for await (const data of parseSSE(stream)) {
    results.push(data);
  }

  assert.deepEqual(results, ["Hello\nPi"]);
});
