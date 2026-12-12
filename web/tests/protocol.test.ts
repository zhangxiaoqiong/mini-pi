import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { parseEvents } from "../src/lib/agent-client";
import { createControl } from "../src/lib/run-control";
import { limits } from "../src/lib/protocol";
import { runSession } from "../src/lib/run-session";
import { chatReducer, initialChatState } from "../src/lib/reducer";
import { readBody } from "../src/server/request-body";
import { eventStream } from "../src/server/sse-writer";

const encode = (s: string) => new TextEncoder().encode(s);
const frame = (event: object) => "data: " + JSON.stringify({ runId: "r", ...event }) + "\n\n";
const start = frame({ type: "run_accepted" });
const end = frame({ type: "run_end", status: "completed" });
const delta = frame({ type: "text_delta", text: "中文" });

function bytes(...chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(chunk);
      c.close();
    }
  });
}

async function collect(...chunks: Uint8Array[]) {
  const events = [];
  for await (const event of parseEvents(bytes(...chunks), "r")) events.push(event);
  return events;
}

test("UTF-8 and SSE boundaries can split at every byte", async () => {
  const events = await collect(...Array.from(encode(start + delta + end), b => Uint8Array.of(b)));
  assert.deepEqual(events[1], { runId: "r", type: "text_delta", text: "中文" });
});

test("complete and partial oversized frames fail before JSON parsing", async () => {
  for (const tail of ["", "\n\n"]) {
    await assert.rejects(collect(encode("data: " + "中".repeat(350000) + tail)), /exceeds/);
  }
});

test("reject malformed data, invalid sequence, foreign ID and missing terminal", async () => {
  for (const s of [delta, start + start, start + delta, start + frame({type:"text_delta", text:3}),
    start + frame({type:"run_end", status:"failed"}), start + end.replace('"r"', '"alien"')]) {
    await assert.rejects(collect(encode(s)));
  }
});

test("partial response survives a broken connection", async () => {
  let state = initialChatState;
  await runSession({
    runId: "r", prompt: "hello", signal: new AbortController().signal,
    async *stream() {
      for await (const e of parseEvents(bytes(encode(start + delta)), "r")) {
        if (e.type === "text_delta") yield e;
      }
    },
    dispatch(e) { state = chatReducer(state, e); }
  });
  assert.equal(state.status, "failed");
  assert.match(JSON.stringify(state.messages), /中文/);
});

test("queue overflow sheds a slow consumer only once", async () => {
  let stops = 0;
  const stream = eventStream(new AbortController().signal, () => stops++, async send => {
    for (let i = 0; i < 5; i++) {
      send({ type: "text_delta", runId: "r", text: "a".repeat(limits.frame - 100) });
    }
  });
  await assert.rejects(stream.getReader().read(), /interrupted/);
  assert.equal(stops, 1);
});

test("immediate Stop waits for acceptance and ignores late cancellation results", async () => {
  let calls = 0;
  const updates: string[] = [];
  const c = createControl(async () => { calls++; return false; }, phase => updates.push(phase));
  c.stop();
  assert.equal(calls, 0);
  c.accept();
  c.stop();
  c.finish();
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.deepEqual(updates, ["cancelling"]);
});

test("rejected abort shows feedback and allows retry", async () => {
  let warning: string | undefined;
  const c = createControl(async () => false, (_, message) => { warning = message; });
  c.accept();
  c.stop();
  await Promise.resolve();
  assert.match(warning ?? "", /not confirmed/);
  c.stop();
  assert.equal(warning, undefined);
});

test("bound actual JSON bytes and enforce same origin and strict fields", async () => {
  const origin = "http://127.0.0.1:3000";
  for (const [body, status] of [["中".repeat(10), 413], ["{", 400], ['{"x":1}',400], ["{}",403]] as const) {
    const result = await readBody(new Request(origin, {
      method: "POST", body, headers: {
        host: "127.0.0.1:3000", origin: status === 403 ? "http://localhost" : origin,
        "content-type": "application/json"
      }
    }), 10, z.object({}).strict());
    assert.ok(result instanceof Response);
    assert.equal(result.status, status);
  }
});
