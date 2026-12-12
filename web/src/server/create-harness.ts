import "server-only";
import path from "node:path";
import {
  AgentHarness, createHarnessConfig, OpenAICompatibleProvider,
  PermissionEngine, createAuditExtension, createDelegationExtension
} from "../../../dist/web-api.js";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing server configuration");
  return value;
}

export async function createWebHarness(): Promise<AgentHarness> {
  const root = required("MINI_PI_PROJECT_ROOT");
  if (!path.isAbsolute(root)) throw new Error("Invalid project root");
  const provider = new OpenAICompatibleProvider({
    baseURL: required("LLM_BASE_URL"),
    apiKey: required("LLM_API_KEY"),
    model: required("LLM_MODEL")
  });
  const config = createHarnessConfig(root);
  config.dataDir = path.join(root, ".mini-pi", "web");
  const permissions = new PermissionEngine({
    multiply: "allow", read: "allow", read_artifact: "allow",
    load_skill: "allow", delegate_tasks: "allow",
    write: "deny", edit: "deny", bash: "deny"
  });
  const harness = new AgentHarness(provider, config, [
    createAuditExtension(), permissions.asExtension(), createDelegationExtension(provider)
  ]);
  try {
    await harness.newSession();
    return harness;
  } catch (error) {
    harness.dispose();
    throw error;
  }
}
