
export const MCP_LIMITS = {
  maxTools: 10,

  maxDescriptionChars: 256,

  maxCatalogBytes: 4096,

  maxResultBytes: 64 * 1024,

  maxTransportBufferBytes: 1024 * 1024,

  connectTimeoutMs: 10000,

  requestTimeoutMs: 15000
} as const;
