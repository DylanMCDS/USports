import Anthropic from "@anthropic-ai/sdk";

import { env } from "@/lib/env";

export const CLAUDE_MODEL = "claude-opus-5-5";
export const CLAUDE_BETA = "server-side-fallback-2026-07-01";
export const CLAUDE_TIMEOUT_MS = 45_000;

/** Superficie mínima del SDK que usamos; los tests inyectan un objeto con esta forma. */
export type ClaudeClient = {
  beta: { messages: { create(params: any): Promise<any> } }; // eslint-disable-line @typescript-eslint/no-explicit-any
};

let override: (() => ClaudeClient) | null = null;

/** Solo para tests: sustituye la fábrica por un cliente falso (null restaura la real). */
export function setClaudeClientFactory(factory: (() => ClaudeClient) | null): void {
  override = factory;
}

/** Fábrica del cliente (solo servidor). La clave se lee al usarla, no al importar. */
export function createClaudeClient(): ClaudeClient {
  if (override) return override();
  return new Anthropic({
    apiKey: env.anthropicApiKey(),
    timeout: CLAUDE_TIMEOUT_MS,
    maxRetries: 2,
  }) as unknown as ClaudeClient;
}

export { Anthropic };
