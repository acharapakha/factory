// The `machines` check: verifies that contract state enums agree with the authoritative
// state-machine JSON files in the repo (drift guard). Dev-only.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Finding } from "./checks.ts";
import { isJson, isObject, loadSchemas } from "./schemas.ts";

const CHECK = "machines";

interface MachineMapping {
  /** Schema ID whose enum is checked. */
  readonly schemaId: string;
  /** Property name when the enum sits on an object property rather than the root schema. */
  readonly property?: string;
  /** Machine base name (looks for `<machine>.machine.json`). */
  readonly machine: string;
  /**
   * Machine states deliberately excluded from the wire enum (for example, request-only states that
   * are never stored on a durable receipt). Every excluded state must still exist in the machine.
   */
  readonly exclude?: readonly string[];
}

const MAPPINGS: readonly MachineMapping[] = [
  { schemaId: "urn:factory:effects:ReceiptState:1", machine: "effect_step" },
  { schemaId: "urn:factory:effects:OperationState:1", machine: "effect_operation" },
  { schemaId: "urn:factory:messaging:TurnState:1", machine: "logical_turn" },
  { schemaId: "urn:factory:messaging:DeliveryState:1", machine: "delivery" },
  {
    schemaId: "urn:factory:messaging:StagedRequest:1",
    property: "state",
    machine: "staged_message",
    exclude: ["allocated"],
  },
  {
    schemaId: "urn:factory:commands:CommandDisposition:1",
    machine: "command_receipt",
    exclude: ["received", "checking", "rejected", "conflict", "replayed"],
  },
  { schemaId: "urn:factory:inventory:ContractLifecycleState:1", machine: "contract_lifecycle" },
];

function finding(rule: string, file: string, what: string, fix: string): Finding {
  return { check: CHECK, rule, file, what, fix };
}

/** Finds `<machine>.machine.json` in `root/machines/` first, then across sibling `packages/`. */
function findMachineFile(root: string, machine: string): string | undefined {
  const filename = `${machine}.machine.json`;
  const local = join(root, "machines", filename);
  if (existsSync(local)) return local;

  const packagesDir = dirname(root);
  if (basename(packagesDir) !== "packages" || !existsSync(packagesDir)) return undefined;

  for (const pkg of readdirSync(packagesDir).sort()) {
    const direct = join(packagesDir, pkg, "machines", filename);
    if (existsSync(direct)) return direct;

    // Also check one level down inside tooling-sim/machines/<domain>/ for staged machines.
    const nestedRoot = join(packagesDir, pkg, "machines");
    if (!existsSync(nestedRoot) || !statSync(nestedRoot).isDirectory()) continue;
    for (const entry of readdirSync(nestedRoot).sort()) {
      const candidate = join(nestedRoot, entry, filename);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

/** Reads the `states` string array from a machine JSON file, or returns an error description. */
function readMachineStates(path: string): readonly string[] | string {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return `is not valid JSON (${e instanceof Error ? e.message : String(e)})`;
  }
  if (!isJson(raw) || !isObject(raw) || !Array.isArray(raw.states)) {
    return "has no states array";
  }
  const states: string[] = [];
  for (const s of raw.states) {
    if (typeof s !== "string" || s.length === 0) return "contains a non-string state";
    states.push(s);
  }
  return states;
}

function compareStates(
  file: string,
  label: string,
  actual: readonly string[],
  machineName: string,
  machineStates: readonly string[],
  exclude: readonly string[],
): Finding[] {
  const out: Finding[] = [];
  const machineSet = new Set(machineStates);
  for (const ex of exclude) {
    if (!machineSet.has(ex)) {
      out.push(
        finding(
          "stale-exclusion",
          file,
          `excluded state "${ex}" no longer exists in ${machineName}.machine.json`,
          "Update the exclusion list in scripts/machines.ts to match the machine file",
        ),
      );
    }
  }
  const excluded = new Set(exclude);
  const expected = new Set(machineStates.filter((s) => !excluded.has(s)));
  const actualSet = new Set(actual);

  const missing = [...expected].filter((s) => !actualSet.has(s)).sort();
  const extra = [...actualSet].filter((s) => !expected.has(s)).sort();
  if (missing.length > 0 || extra.length > 0) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing: ${missing.join(", ")}`);
    if (extra.length > 0) parts.push(`extra: ${extra.join(", ")}`);
    out.push(
      finding(
        "state-mismatch",
        file,
        `${label} does not match ${machineName}.machine.json (${parts.join("; ")})`,
        "Update the schema enum and the machine file together",
      ),
    );
  }
  return out;
}

export function machinesCheck(root: string): readonly Finding[] {
  if (!existsSync(join(root, "schemas"))) return [];
  const { schemas } = loadSchemas(root);
  const byId = new Map(schemas.map((s) => [String(s.schema.$id), s]));
  const out: Finding[] = [];

  for (const mapping of MAPPINGS) {
    const schema = byId.get(mapping.schemaId);
    if (schema === undefined) {
      out.push(
        finding(
          "missing-schema",
          mapping.schemaId,
          `mapped state schema ${mapping.schemaId} is missing or was renamed`,
          "Restore the schema or update MAPPINGS in scripts/machines.ts",
        ),
      );
      continue;
    }

    const rawTarget =
      mapping.property === undefined
        ? schema.schema
        : isObject(schema.schema.properties)
          ? schema.schema.properties[mapping.property]
          : undefined;
    const targetNode = isObject(rawTarget) ? rawTarget : undefined;
    if (targetNode === undefined || !Array.isArray(targetNode.enum)) {
      out.push(
        finding(
          "missing-enum",
          schema.file,
          `${mapping.schemaId}${mapping.property ? `.${mapping.property}` : ""} has no string enum`,
          "Declare an explicit string enum matching the state machine",
        ),
      );
      continue;
    }
    if (targetNode["x-factory-open"] === true || "x-extensible-enum" in targetNode) {
      out.push(
        finding(
          "open-enum",
          schema.file,
          `${mapping.schemaId}${mapping.property ? `.${mapping.property}` : ""} is marked open; state enums must stay closed`,
          "Remove x-factory-open so the generated validator rejects states outside the machine",
        ),
      );
      continue;
    }
    const actual = targetNode.enum.filter((v): v is string => typeof v === "string");

    const machinePath = findMachineFile(root, mapping.machine);
    if (machinePath === undefined) {
      out.push(
        finding(
          "missing-machine",
          schema.file,
          `cannot find ${mapping.machine}.machine.json for ${mapping.schemaId}`,
          `Ensure ${mapping.machine}.machine.json exists in machines/ or a sibling package's machines/ directory`,
        ),
      );
      continue;
    }

    const states = readMachineStates(machinePath);
    if (typeof states === "string") {
      out.push(
        finding(
          "malformed-machine",
          `${mapping.machine}.machine.json`,
          states,
          "Fix the machine JSON file to declare a valid states array",
        ),
      );
      continue;
    }

    const label = mapping.property ? `${schema.name}.${mapping.property}` : schema.name;
    out.push(...compareStates(schema.file, label, actual, mapping.machine, states, mapping.exclude ?? []));
  }

  // Also check temporal-declaration.schema.json's lifecycle enum against contract_lifecycle.
  const declMetaPath = join(root, "scripts", "temporal-declaration.schema.json");
  if (existsSync(declMetaPath)) {
    const lifecycleMachine = findMachineFile(root, "contract_lifecycle");
    if (lifecycleMachine !== undefined) {
      const states = readMachineStates(lifecycleMachine);
      if (Array.isArray(states)) {
        const metaRaw: unknown = JSON.parse(readFileSync(declMetaPath, "utf8"));
        const lifecycleEnum =
          isJson(metaRaw) &&
          isObject(metaRaw) &&
          isObject(metaRaw.properties) &&
          isObject(metaRaw.properties.lifecycle) &&
          Array.isArray(metaRaw.properties.lifecycle.enum)
            ? metaRaw.properties.lifecycle.enum.filter((v): v is string => typeof v === "string")
            : [];
        out.push(
          ...compareStates(
            "scripts/temporal-declaration.schema.json",
            "TemporalDeclaration.lifecycle",
            lifecycleEnum,
            "contract_lifecycle",
            states,
            [],
          ),
        );
      }
    }
  }

  return out;
}
