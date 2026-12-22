import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv } from "ajv";
import { parseDocument } from "yaml";
import type { CharterFrontMatter, CoWrite } from "./charter.ts";
import type { Finding } from "./checks.ts";
import { refuseSymlinks } from "./generate.ts";

/** Both the registry and its closed format belong to platform-db. */
export const REGISTRY = "packages/platform-db/schema/tables.yaml";
export const PLATFORM = "platform";

interface Grant {
  readonly connector: string;
  readonly port: string;
  readonly feature: string;
  readonly operations: readonly string[];
}

interface Table {
  readonly owner: string;
  readonly scope: "tenant" | "installation" | "global";
  readonly readers?: readonly string[];
  readonly appends?: Readonly<Record<string, readonly string[]>>;
  readonly grants?: readonly Grant[];
}

interface Registry {
  readonly tables: Readonly<Record<string, Table>>;
  readonly co_writes?: Omit<CoWrite, "reason">;
}

const schema: unknown = JSON.parse(
  readFileSync(new URL("../../../platform-db/schema/tables.schema.json", import.meta.url), "utf8"),
);
if (typeof schema !== "object" || schema === null) throw new Error("tables.schema.json is not an object");
const validate = new Ajv({ ownProperties: true }).compile<Registry>(schema);

export function readRegistry(root: string, findings: Finding[]): Registry | "missing" | undefined {
  const invalid = (detail: string, coWrite = false): undefined => {
    findings.push({ check: "C2", rule: coWrite ? "cowrite-table-drift" : "tables-drift", file: REGISTRY, detail });
  };
  const real = refuseSymlinks(root, REGISTRY);
  if (!real.ok) return invalid(real.error);
  const path = join(root, REGISTRY);
  if (!existsSync(path)) return "missing";
  const doc = parseDocument(readFileSync(path, "utf8"), { stringKeys: true });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) return invalid(`invalid YAML: ${problem.message.split("\n")[0]}. Fix the registry`);
  const data: unknown = doc.toJS({ maxAliasCount: 0 });
  if (validate(data)) return data;
  const error = validate.errors?.[0];
  const at = error?.instancePath || "registry";
  const extra = error && "additionalProperty" in error.params ? ` "${String(error.params.additionalProperty)}"` : "";
  return invalid(
    `${at} ${error?.message ?? "is invalid"}${extra}. Follow platform-db's table registry`,
    at.startsWith("/co_writes"),
  );
}

/** Derive each feature's available operations before checking what its charter requests or delegates. */
export function registryRights(
  registry: Registry,
  charters: ReadonlyMap<string, CharterFrontMatter>,
  findings: Finding[],
) {
  const rights = new Map<string, { owns: string[]; reads: Set<string>; appends: Map<string, Set<string>> }>();
  for (const charter of charters.values()) {
    if (charter.kind === "feature") rights.set(charter.name, { owns: [], reads: new Set(), appends: new Map() });
  }
  const drift = (detail: string): void => {
    findings.push({ check: "C2", rule: "tables-drift", file: REGISTRY, detail });
  };
  const charterOf = (kind: CharterFrontMatter["kind"], name: string): CharterFrontMatter | undefined =>
    [...charters.values()].find((charter) => charter.kind === kind && charter.name === name);
  const ports = charterOf("ports", "ports")?.entries ?? [];
  for (const [name, table] of Object.entries(registry.tables)) {
    const feature = (unit: string) => {
      const known = rights.get(unit);
      if (!known) drift(`${name} names unknown feature ${unit}. Name a workspace feature`);
      return known;
    };
    if (table.owner !== PLATFORM) {
      feature(table.owner)?.owns.push(name);
      if (table.appends !== undefined)
        drift(`${name} is feature-owned. Declare append functions only on platform tables`);
    }
    for (const reader of table.readers ?? []) feature(reader)?.reads.add(name);
    for (const [method, callers] of Object.entries(table.appends ?? {})) {
      for (const caller of callers) {
        const allowed = feature(caller);
        if (!allowed) continue;
        const methods = allowed.appends.get(name) ?? new Set<string>();
        methods.add(method);
        allowed.appends.set(name, methods);
      }
    }
    for (const grant of table.grants ?? []) {
      const connector = charterOf("connector", grant.connector);
      const allowed = feature(grant.feature);
      const requested = charterOf("feature", grant.feature)?.tables;
      if (
        connector?.implements_port?.replace(/^ports\//, "") !== grant.port ||
        !ports.some((entry) => entry === grant.port || entry === `./${grant.port}`)
      ) {
        drift(`${name} grants ${grant.connector} the wrong port. Name a connector that implements ${grant.port}`);
      }
      for (const operation of grant.operations) {
        const owns = allowed?.owns.includes(name) && requested?.owns?.includes(name);
        const permitted =
          operation === "read"
            ? owns || (allowed?.reads.has(name) && requested?.reads?.includes(name))
            : operation === "fenced_write"
              ? owns
              : operation.startsWith("append:") &&
                allowed?.appends.get(name)?.has(operation.slice(7)) &&
                requested?.appends?.includes(name);
        if (table.scope !== "tenant" || !permitted)
          drift(
            `${grant.connector} cannot receive ${operation} on ${name}. Delegate only tenant operations held by ${grant.feature}`,
          );
      }
    }
  }
  return rights;
}
