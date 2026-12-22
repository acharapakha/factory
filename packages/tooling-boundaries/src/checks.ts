import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { emptySections, parseCharter } from "./charter.ts";
import { DEPENDENCY_FIELDS, DEV_ONLY_KINDS, type Unit } from "./workspace.ts";

/** The checks implemented so far. */
export const CHECKS = ["C1", "C2", "C9"] as const;
export type CheckId = (typeof CHECKS)[number];

/** Every rule each check can report. The fixture runner proves each one with a fixture. */
export const RULES = {
  C1: ["charter-missing", "charter-invalid", "kind-mismatch", "section-empty", "folder-not-unique"],
  C2: [
    "generated-stale",
    "undeclared-dep",
    "missing-dep",
    "extra-export",
    "missing-export",
    "registry-missing",
    "tables-drift",
    "second-cowrite",
    "cowrite-table-drift",
  ],
  C9: ["dev-only-in-runtime-deps"],
} as const satisfies Record<CheckId, readonly string[]>;
export type Rule = (typeof RULES)[CheckId][number];

export interface Finding {
  readonly check: CheckId;
  readonly rule: Rule;
  /** Path from the workspace root. */
  readonly file: string;
  /** What is wrong, then how to fix it. */
  readonly detail: string;
}

/** C1: every unit has a charter with valid front matter, a kind and name its folder agrees with, and no empty section. */
export function checkCharters(root: string, units: readonly Unit[]): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: Rule, file: string, detail: string): void => {
    findings.push({ check: "C1", rule, file, detail });
  };

  const byFolder = new Map<string, string[]>();
  for (const unit of units) byFolder.set(unit.folder, [...(byFolder.get(unit.folder) ?? []), unit.dir]);
  for (const [folder, dirs] of byFolder) {
    if (dirs.length > 1) {
      add(
        "folder-not-unique",
        dirs.join(", "),
        `folder name "${folder}" is used ${dirs.length} times. Rename all but one`,
      );
    }
  }

  for (const unit of units) {
    const file = `${unit.dir}/CHARTER.md`;
    if (!unit.placement.ok) add("kind-mismatch", unit.dir, `${unit.placement.reason}. Rename the folder`);
    const path = join(root, file);
    if (!existsSync(path)) {
      add(
        "charter-missing",
        file,
        "the unit has no charter. Write one: front matter, what and why, Boundary, Interface, State",
      );
      continue;
    }
    const charter = parseCharter(readFileSync(path, "utf8"));
    if (!charter.ok) {
      for (const problem of charter.error) add("charter-invalid", file, `${problem}. Fix the front matter`);
      continue;
    }
    const { kind, name } = charter.value.frontMatter;
    if (unit.placement.ok && (unit.placement.kind !== kind || unit.placement.name !== name)) {
      add(
        "kind-mismatch",
        file,
        `declares ${kind} "${name}" but the folder ${unit.dir} means ${unit.placement.kind} "${unit.placement.name}". Fix the kind and name, or move the unit`,
      );
    }
    for (const problem of emptySections(charter.value.body, kind)) {
      add("section-empty", file, `${problem}. Write the section; "none" is allowed`);
    }
  }
  return findings;
}

/**
 * What a dependency entry points at, the way pnpm reads it: an alias
 * (`workspace:<name>@<range>`), a relative path (`workspace:../x`, `link:`, `file:`,
 * `portal:`), or else the key itself.
 */
export function dependencyTarget(key: string, spec: string): { name: string } | { path: string } {
  const local = /^(?:workspace|link|file|portal):(\.{1,2}\/.*|\.{1,2}|\/.*)$/.exec(spec)?.[1];
  if (local !== undefined) return { path: local };
  const alias = /^workspace:((?:@[^/@]+\/)?[^@]+)@/.exec(spec)?.[1];
  return { name: alias ?? key };
}

/** C9: no unit lists a dev-only unit (tooling, testkit) as a runtime dependency. */
export function checkDevOnlyDependencies(root: string, units: readonly Unit[]): Finding[] {
  const byName = new Map<string, string>();
  const byPath = new Map<string, string>();
  for (const unit of units) {
    if (!unit.placement.ok || !DEV_ONLY_KINDS.has(unit.placement.kind)) continue;
    if (unit.manifest.name !== undefined) byName.set(unit.manifest.name, unit.placement.kind);
    byPath.set(resolve(root, unit.dir), unit.placement.kind);
  }
  const findings: Finding[] = [];
  for (const unit of units) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const [dependency, spec] of Object.entries(unit.manifest[field] ?? {})) {
        const target = dependencyTarget(dependency, spec);
        const kind = "path" in target ? byPath.get(resolve(root, unit.dir, target.path)) : byName.get(target.name);
        if (kind === undefined) continue;
        findings.push({
          check: "C9",
          rule: "dev-only-in-runtime-deps",
          file: `${unit.dir}/package.json`,
          detail: `${field} lists ${dependency}, a dev-only ${kind} unit. Move it to devDependencies`,
        });
      }
    }
  }
  return findings;
}
