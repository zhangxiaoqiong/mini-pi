
export const SKILL_LIMITS = {
  maxFileBytes: 16 * 1024,

  // Keep the serialized tool result below the
  // ToolResultOffloader threshold (8192 bytes).
  maxResultBytes: 6 * 1024,

  maxSkills: 20,

  maxCatalogBytes: 4096,

  maxDescriptionChars: 256
} as const;
