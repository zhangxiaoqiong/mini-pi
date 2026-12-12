import "server-only";
import { createWebHarness } from "./create-harness";
import { RunManager } from "./run-manager";

const globals = globalThis as typeof globalThis & {
  miniPiRunManager?: RunManager<Awaited<ReturnType<typeof createWebHarness>>>;
};

export const runManager = globals.miniPiRunManager ??= new RunManager(createWebHarness);
