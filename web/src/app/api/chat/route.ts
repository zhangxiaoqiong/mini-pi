import { chat } from "@/server/chat";
import { runManager } from "@/server/run-manager-instance";

export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  return chat(request, runManager);
}
