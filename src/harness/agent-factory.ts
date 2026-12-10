
import path from "node:path";
import { mkdir } from "node:fs/promises";

import { Agent } from "../agent/agent.js";

import type {
  ModelProvider
} from "../ai/provider.js";

import type {
  SessionData
} from "../session/types.js";

import { Workspace } from "../tools/workspace.js";
import { multiplyTool } from "../tools/multiply.js";

import {
  createReadTool
} from "../tools/read.js";

import {
  createWriteTool
} from "../tools/write.js";

import {
  createEditTool
} from "../tools/edit.js";

import {
  createBashTool
} from "../tools/bash.js";

import {
  createArtifactTool
} from "../tools/artifact.js";

import {
  ArtifactStore
} from "../context/offload.js";

import { SkillLoader } from "../skills/loader.js";
import { createSkillTool } from "../tools/skill.js";

import {
  ExtensionManager
} from "../extensions/manager.js";

import type {
  HarnessConfig
} from "./config.js";

export class AgentFactory {
  constructor(
    private readonly provider: ModelProvider,
    private readonly config: HarnessConfig,

    private readonly extensions: ExtensionManager =
      new ExtensionManager()
  ) {}

  async create(
    session: SessionData
  ): Promise<Agent> {
    const id = session.header.sessionId;

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      throw new Error("Invalid session ID");
    }

    // Load and validate skills before creating any
    // session-scoped resources.
    const skillLoader = new SkillLoader(
      path.join(
        this.config.projectRoot,
        ".agents",
        "skills"
      ),
      this.config.projectRoot
    );

    await skillLoader.load();

    const workspaceRoot = path.join(
      this.config.dataDir,
      "workspaces",
      id
    );

    const workspace = new Workspace(
      workspaceRoot
    );

    const artifactStore = new ArtifactStore(
      path.join(
        this.config.dataDir,
        "artifacts",
        id
      )
    );

    const tools = [
      multiplyTool,
      createReadTool(workspace),
      createWriteTool(workspace),
      createEditTool(workspace),
      createBashTool(workspaceRoot),
      createArtifactTool(artifactStore),

      ...(
        skillLoader.list().length > 0
          ? [createSkillTool(skillLoader)]
          : []
      ),

      ...this.extensions.getTools()
    ];

    const wrappedTools = tools.map(
      tool => this.extensions.wrapTool(tool, id)
    );

    // The Agent factory validates tool registration
    // and schemas before any workspace is created.
    const agent = new Agent(
      this.provider,
      wrappedTools,
      {
        sessionId: id,

        initialMessages: session.messages,

        maxTurns: this.config.maxTurns,

        context: this.config.context,

        artifactStore
      }
    );

    await mkdir(workspaceRoot, {
      recursive: true,
      mode: 0o700
    });

    return agent;
  }
}
