import { z } from "zod";
import { limits } from "@/lib/protocol";
import { readBody } from "@/server/request-body";
import { runManager } from "@/server/run-manager-instance";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request, limits.control, z.object({}).strict());
  if (body instanceof Response) return body;
  try {
    return new Response(null, { status: await runManager.reset() ? 204 : 409 });
  } catch {
    return new Response(null, { status: 500 });
  }
}
