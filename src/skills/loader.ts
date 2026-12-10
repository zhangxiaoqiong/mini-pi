
import path from "node:path";

import {
  lstat,
  readdir,
  readFile,
  realpath
} from "node:fs/promises";

import type {
  Dirent,
  Stats
} from "node:fs";

import { parse } from "yaml";

import { SKILL_LIMITS } from "./limits.js";

import {
  formatSkillResult
} from "./format.js";

export interface SkillMetadata {
  name: string;
  description: string;
}

interface Skill extends SkillMetadata {
  body: string;
}

const CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export class SkillLoader {
  private readonly skills =
    new Map<string, Skill>();

  constructor(
    private readonly root: string,
    private readonly boundaryRoot?: string
  ) {}

  async load(): Promise<void> {
    const discovered = new Map<string, Skill>();

    let entries: Dirent[] = [];

    try {
      const info = await lstat(this.root);

      if (
        !info.isDirectory() ||
        info.isSymbolicLink()
      ) {
        throw new Error("Invalid skills directory");
      }

      await this.assertWithinBoundary();

      entries = await readdir(this.root, {
        withFileTypes: true
      });

    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code
        === "ENOENT"
      ) {
        this.skills.clear();
        return;
      }

      throw error;
    }

    for (const entry of entries) {
      if (
        !entry.isDirectory() ||
        entry.isSymbolicLink()
      ) {
        continue;
      }

      const target = path.join(
        this.root,
        entry.name,
        "SKILL.md"
      );

      let info: Stats;

      try {
        info = await lstat(target);

      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code
          === "ENOENT"
        ) {
          continue;
        }

        throw error;
      }

      if (!info.isFile() || info.isSymbolicLink()) {
        throw new Error("Invalid SKILL.md");
      }

      if (info.size > SKILL_LIMITS.maxFileBytes) {
        throw new Error("Skill exceeds size limit");
      }

      const content = await readFile(target, "utf8");

      if (
        Buffer.byteLength(content, "utf8") >
        SKILL_LIMITS.maxFileBytes
      ) {
        throw new Error("Skill exceeds size limit");
      }

      const skill = this.parseSkill(content);

      if (skill.name !== entry.name) {
        throw new Error(
          "Skill name must match directory name"
        );
      }

      if (discovered.has(skill.name)) {
        throw new Error(`Duplicate skill: ${skill.name}`);
      }

      discovered.set(skill.name, skill);
    }

    if (discovered.size > SKILL_LIMITS.maxSkills) {
      throw new Error("Too many registered skills");
    }

    const catalog = [...discovered.values()]
      .map(({ name, description }) => ({
        name,
        description
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const catalogBytes = Buffer.byteLength(
      JSON.stringify(catalog),
      "utf8"
    );

    if (
      catalogBytes > SKILL_LIMITS.maxCatalogBytes
    ) {
      throw new Error(
        "Skill catalog exceeds size limit"
      );
    }

    // Publish only a fully validated catalog.
    this.skills.clear();

    for (const [name, skill] of discovered) {
      this.skills.set(name, skill);
    }
  }

  // Reject a skills root that resolves outside the
  // trusted project root, including through a
  // symlinked parent component.
  private async assertWithinBoundary(): Promise<void> {
    if (!this.boundaryRoot) return;

    const [rootReal, boundaryReal] =
      await Promise.all([
        realpath(this.root),
        realpath(this.boundaryRoot)
      ]);

    const relative = path.relative(
      boundaryReal,
      rootReal
    );

    const outside =
      path.isAbsolute(relative) ||
      relative === ".." ||
      relative.startsWith(".." + path.sep);

    if (outside) {
      throw new Error(
        "Skill root is outside project root"
      );
    }
  }

  private parseSkill(content: string): Skill {
    let normalized = content;

    // Strip a UTF-8 BOM before parsing frontmatter.
    if (normalized.charCodeAt(0) === 0xfeff) {
      normalized = normalized.slice(1);
    }

    normalized = normalized.replace(/\r\n/g, "\n");

    const match = normalized.match(
      /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/
    );

    if (!match) {
      throw new Error("Invalid skill frontmatter");
    }

    const data: unknown = parse(match[1], {
      maxAliasCount: 0
    });

    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data)
    ) {
      throw new Error("Invalid skill metadata");
    }

    const metadata = data as Record<string, unknown>;

    const { name, description } = metadata;

    if (
      typeof name !== "string" ||
      name.length > 64 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) ||
      typeof description !== "string" ||
      !description.trim() ||
      description.length >
        SKILL_LIMITS.maxDescriptionChars
    ) {
      throw new Error("Invalid skill metadata");
    }

    if (CONTROL_CHARS.test(description)) {
      throw new Error(
        "Skill contains unsupported control characters"
      );
    }

    const body = match[2].trim();

    if (!body) {
      throw new Error("Empty skill instructions");
    }

    if (CONTROL_CHARS.test(body)) {
      throw new Error(
        "Skill contains unsupported control characters"
      );
    }

    const result = formatSkillResult(name, body);

    if (
      Buffer.byteLength(result, "utf8") >
      SKILL_LIMITS.maxResultBytes
    ) {
      throw new Error(
        `Skill result exceeds size limit: ${name}`
      );
    }

    return { name, description, body };
  }

  list(): SkillMetadata[] {
    return [...this.skills.values()]
      .map(({ name, description }) => ({
        name,
        description
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(name: string): string {
    const skill = this.skills.get(name);

    if (!skill) {
      throw new Error(`Unknown skill: ${name}`);
    }

    return skill.body;
  }
}
