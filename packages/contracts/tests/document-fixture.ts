import { cpSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { documentsFreshness, writeDocuments } from "../scripts/documents.ts";
import { buildEvents, EVENTS_DOCUMENTS } from "../scripts/events.ts";
import { lintedSchemas } from "../scripts/generate.ts";
import { buildTemporal, TEMPORAL_DOCUMENTS } from "../scripts/temporal.ts";
import { buildTools, TOOLS_DOCUMENTS } from "../scripts/tools.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
// Only catalogue edits can reuse these schemas. Schema edits get a private tree and run lint again.
export const inputs = lintedSchemas(PACKAGE);
const events = { source: EVENTS_DOCUMENTS.source, build: (root: string) => buildEvents(root, inputs) };
const tools = { source: TOOLS_DOCUMENTS.source, build: (root: string) => buildTools(root, inputs) };
const temporal = { source: TEMPORAL_DOCUMENTS.source, build: (root: string) => buildTemporal(root, inputs) };
const sources = { events: [events], mcp: [tools], temporal: [events, tools, temporal] };
export function copyInputs(kind: keyof typeof sources, options?: { documents?: boolean; editSchemas?: boolean }) {
  const root = mkdtempSync(join(tmpdir(), `contracts-${kind}-`));
  if (options?.editSchemas) cpSync(join(PACKAGE, "schemas"), join(root, "schemas"), { recursive: true });
  else symlinkSync(join(PACKAGE, "schemas"), join(root, "schemas"), "dir");
  symlinkSync(join(PACKAGE, "settings"), join(root, "settings"), "dir");
  for (const part of options?.documents && kind === "temporal" ? ["temporal", "http", "events", "mcp"] : [kind]) {
    cpSync(join(PACKAGE, part), join(root, part), { recursive: true });
  }
  if (options?.documents) writeDocuments(root, sources[kind], (text) => text);
  return root;
}
export function documentFindings(root: string, kind: keyof typeof sources) {
  return documentsFreshness(root, sources[kind], (text) => text).map((f) => `${f.rule} ${f.file}`);
}
