import { z } from "zod";

export async function readBody<T>(
  request: Request, limit: number, schema: z.ZodType<T>
): Promise<T | Response> {
  const origin = request.headers.get("origin");
  // Next may normalize the request URL to localhost. Check the wire Host.
  const host = request.headers.get("host");
  if (!host || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
      origin !== "http://" + host) {
    return new Response(null, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return new Response(null, { status: 415 });
  }

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        return new Response(null, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    return schema.parse(JSON.parse(text + decoder.decode()));
  } catch {
    void reader.cancel().catch(() => {});
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }
}
