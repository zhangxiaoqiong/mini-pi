import { createHarnessConfig } from "../../../../../dist/web-api.js";

export const runtime = "nodejs";

export function GET(): Response {
  return Response.json({
    status: "ok",
    maxTurns: createHarnessConfig().maxTurns
  });
}
