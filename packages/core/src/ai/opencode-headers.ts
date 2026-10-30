import type { AIEndpoint } from "../types";
import { isOpencodeEndpointUrl } from "../utils/api";

/**
 * OpenCode Console (pay-as-you-go and the Go subscription) requires a stable
 * session id on every request so that a conversation can be routed to the same
 * upstream and reuse its prompt cache. Without it the gateway rejects the call:
 *
 *   400 {"type":"error","error":{"type":"MissingSessionID",
 *        "message":"Request is missing x-opencode-session and cannot be routed efficiently."}}
 *
 * The header value only has to stay stable for a conversation; the id below is
 * derived from the endpoint, so it survives restarts without extra persistence.
 */
export const OPENCODE_SESSION_HEADER = "x-opencode-session";

const HASH_OFFSET_BASIS = 0x811c9dc5;
const HASH_PRIME = 0x01000193;

export { isOpencodeEndpointUrl };

function hashSeed(seed: string): string {
  let hash = HASH_OFFSET_BASIS;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, HASH_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function buildOpencodeSessionId(seed: string): string {
  return `ses_readai_${hashSeed(seed || "readai")}`;
}

export function getOpencodeSessionHeadersForUrl(
  url?: string,
  seed?: string,
): Record<string, string> {
  if (!isOpencodeEndpointUrl(url)) return {};
  return { [OPENCODE_SESSION_HEADER]: buildOpencodeSessionId(seed || url || "readai") };
}

export function getOpencodeSessionHeaders(
  endpoint: Pick<AIEndpoint, "id" | "baseUrl">,
): Record<string, string> {
  return getOpencodeSessionHeadersForUrl(
    endpoint.baseUrl,
    `${endpoint.id}:${endpoint.baseUrl ?? ""}`,
  );
}
