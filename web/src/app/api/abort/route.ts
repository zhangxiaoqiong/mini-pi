import { z } from "zod";
import { limits, requestId } from "@/lib/protocol";
import { readBody } from "@/server/request-body";
import { runManager } from "@/server/run-manager-instance";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request, limits.control, z.object({ requestId }).strict());
  if (body instanceof Response) return body;
  return Response.json({ accepted: runManager.abort(body.requestId) });
}
