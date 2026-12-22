import { digest } from "@acharapakha/factory-contracts/digest";

// Persist the operation across lost responses and restarts without publishing the caller's ID.
export function operationMarker(id: string) {
  return `\n\n<!-- factory:open-pr:${digest(id)} -->`;
}

// Only the connector's final marker is outside the rendered representation.
export function splitOperation(text: string) {
  const normalized = text.replaceAll("\r\n", "\n");
  const match = /\n\n<!-- factory:open-pr:sha256:[0-9a-f]{64} -->$/.exec(normalized);
  return match ? { body: normalized.slice(0, match.index), marker: match[0] } : { body: normalized, marker: "" };
}
