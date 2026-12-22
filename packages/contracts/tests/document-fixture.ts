// Exercise the real document comparison with just the affected sources.
// The combined catalogue also depends on events, tools and HTTP operations.
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { documentsFreshness } from "../scripts/documents.ts";
import { ASYNCAPI_FILE, EVENTS_DOCUMENTS } from "../scripts/events.ts";
import {
  ACTIVITY_VALIDATORS_FILE,
  CATALOGUE_FILE,
  SCHEMA_VALIDATORS_FILE,
  SIGNAL_VALIDATORS_FILE,
  TEMPORAL_DOCUMENTS,
  TEMPORAL_MODULE_FILE,
} from "../scripts/temporal.ts";
import { CATALOGUE_FILE as MCP_FILE, TOOLS_DOCUMENTS } from "../scripts/tools.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const sources = {
  events: [EVENTS_DOCUMENTS],
  mcp: [TOOLS_DOCUMENTS],
  temporal: [EVENTS_DOCUMENTS, TOOLS_DOCUMENTS, TEMPORAL_DOCUMENTS],
};

export function copyInputs(kind: keyof typeof sources, options?: { documents: boolean }): string {
  const root = mkdtempSync(join(tmpdir(), `contracts-${kind}-`));
  for (const part of ["schemas", "settings", kind]) cpSync(join(PACKAGE, part), join(root, part), { recursive: true });
  if (!options?.documents) return root;
  const paths =
    kind === "temporal"
      ? [
          "events",
          "mcp",
          "http",
          ASYNCAPI_FILE,
          MCP_FILE,
          TEMPORAL_MODULE_FILE,
          ACTIVITY_VALIDATORS_FILE,
          SCHEMA_VALIDATORS_FILE,
          SIGNAL_VALIDATORS_FILE,
          CATALOGUE_FILE,
        ]
      : [kind === "events" ? ASYNCAPI_FILE : MCP_FILE];
  for (const path of paths) {
    cpSync(join(PACKAGE, path), join(root, path), { recursive: true });
  }
  return root;
}

export function documentFindings(root: string, kind: keyof typeof sources): string[] {
  return documentsFreshness(root, sources[kind]).map((f) => `${f.rule} ${f.file}`);
}
