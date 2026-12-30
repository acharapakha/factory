// Dev-only. Read the same machine data as the transition generator, without importing either domain.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { Finding } from "./checks.ts";

const machines = [
  ["ItemStatus", "domain/work", "item"],
  ["StageStatus", "domain/work", "stage_traversal"],
  ["TaskStatus", "domain/work", "task"],
  ["RunPhase", "domain/runs", "run"],
] as const;

/** Materialize ordinary schemas so the profile, standalone generator and published documents all see identical enums. */
export function workStates(root: string, write = false): Finding[] {
  if (!existsSync(join(root, "schemas/work/WorkStatus.schema.yaml"))) return [];
  const findings: Finding[] = [];
  for (const [name, unit, machine] of machines) {
    const source = `${unit}/machines/${machine}.machine.json`;
    const data: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "../..", source), "utf8"));
    if (
      !data ||
      typeof data !== "object" ||
      !("states" in data) ||
      !Array.isArray(data.states) ||
      !data.states.length ||
      !data.states.every((state: unknown) => typeof state === "string")
    ) {
      throw new Error(`Invalid states in ${source}`);
    }
    const file = `schemas/work/${name}.schema.yaml`;
    const expected =
      `# Generated from ${source} by contracts generate.\n` +
      stringify({
        $schema: "https://json-schema.org/draft/2020-12/schema",
        $id: `urn:factory:work:${name}:1`,
        title: name,
        description:
          name === "ItemStatus"
            ? "Item state, taken_over after an owner takeover, or unknown."
            : `State of the ${machine} machine, or unknown when the reader has no reliable state.`,
        type: "string",
        pattern: "^[a-z][a-z0-9_]{0,63}$",
        enum: [...data.states, ...(name === "ItemStatus" ? ["taken_over"] : []), "unknown"],
        "x-factory-open": true,
      });
    const path = join(root, file);
    if (existsSync(path) && readFileSync(path, "utf8") === expected) continue;
    if (write) writeFileSync(path, expected);
    else
      findings.push({
        check: "freshness",
        rule: "work-states",
        file,
        what: `states differ from ${source}`,
        fix: "Run contracts generate",
      });
  }
  return findings;
}
