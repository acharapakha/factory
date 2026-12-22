import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { emptySections, parseCharter } from "./charter.ts";
import { DEPENDENCY_FIELDS, DEV_ONLY_KINDS, type Package, packagesOf, type Unit } from "./workspace.ts";

/** The checks implemented so far. */
export const CHECKS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10"] as const;
export type CheckId = (typeof CHECKS)[number];
/** What `boundaries check` runs. C7 bundles real code, so it has its own command (`bundle`) and CI step. */
export const CHECK_RUN: readonly CheckId[] = CHECKS.filter((check) => check !== "C7");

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
  C3: [
    "no-domain-to-domain",
    "no-feature-to-feature",
    "no-feature-to-connector",
    "workflow-zone-pure",
    "workflow-not-own-activities",
    "host-zone-no-db",
    "api-zone-no-temporal",
    "app-not-to-domain",
    "app-ports-type-only",
    "client-contracts-only",
    "connector-own-port-only",
    "ports-no-runtime",
    "entry-points-only",
    "tests-through-entry-points",
    "cowrite-type-confined",
    "sql-tag-in-platform-db-only",
    "no-circular",
    "import-matrix",
    "inline-type-import",
    "undeclared-import",
  ],
  C4: [
    "domain-global",
    "domain-random",
    "domain-import",
    "workflow-global",
    "workflow-import",
    "purity-not-wired",
    "purity-suppressed",
    "zone-unanalysable",
  ],
  C6: [
    "contracts-unreadable",
    "stale-obligation",
    "provisional-name",
    "contract-kind-mismatch",
    "two-implementers",
    "wrong-implementer",
    "caller-not-authorized",
    "undeclared-caller",
    "receiver-mismatch",
    "open-input",
  ],
  C5: ["sdk-outside-calls", "undeclared-call-string", "dynamic-call-name", "calls-unanalysable"],
  C7: [
    "module-not-allowed",
    "ignore-modules",
    "zone-without-entry",
    "workflow-import-not-allowed",
    "unit-name-invalid",
    "scan-unanalysable",
  ],
  C8: ["app-extra-module", "app-exports", "app-no-main", "app-unanalysable"],
  C9: ["dev-only-in-runtime-deps"],
  C10: ["protected-glob-unowned"],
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
 * Where a dependency entry comes from, read from its spec the way pnpm reads it, never
 * from its key alone: a workspace package (`workspace:*`, `workspace:<name>@<range>`), a
 * local path (`workspace:../x`, `link:`, `file:`, `portal:`, `./x`, `../x`, `/x`), a registry
 * package (a range or tag, or the target of `npm:<name>@<range>`), or anything else (git, URL).
 */
export type DependencySource =
  | { readonly from: "workspace"; readonly name: string }
  | { readonly from: "path"; readonly path: string }
  | { readonly from: "registry"; readonly name: string }
  | { readonly from: "other" };

export function dependencySource(key: string, spec: string): DependencySource {
  const workspace = /^workspace:(.*)$/.exec(spec)?.[1];
  if (workspace !== undefined) {
    if (/^(\.{1,2}(\/|$)|\/)/.test(workspace)) return { from: "path", path: workspace };
    const alias = /^((?:@[^/@]+\/)?[^@/]+)@/.exec(workspace)?.[1];
    return { from: "workspace", name: alias ?? key };
  }
  const local = /^(?:link|file|portal):(.*)$/.exec(spec)?.[1];
  if (local !== undefined) return { from: "path", path: local };
  if (/^(\.{1,2}(\/|$)|\/|~\/)/.test(spec)) return { from: "path", path: spec };
  if (spec.startsWith("npm:")) {
    const target = /^npm:((?:@[^/@]+\/)?[^@/]+)(?:@[^/]*)?$/.exec(spec)?.[1];
    return target === undefined ? { from: "other" } : { from: "registry", name: target };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(spec) || spec.includes("/")) return { from: "other" };
  return { from: "registry", name: key };
}

/** Finds the workspace package a dependency of the package at `from` resolves to, if any. A registry name that is a package's name counts as that package. */
export function dependencyResolver(
  root: string,
  packages: readonly Package[],
): (source: DependencySource, from: string) => Package | undefined {
  const byName = new Map(packages.flatMap((p) => (p.manifest.name === undefined ? [] : [[p.manifest.name, p]])));
  const byPath = new Map(packages.map((p) => [resolve(root, p.dir), p]));
  return (source, from) => {
    if (source.from === "path") return byPath.get(resolve(root, from, source.path));
    return source.from === "other" ? undefined : byName.get(source.name);
  };
}

/** The dev-only kind of a package's units, if it holds any. */
export const devOnlyKind = (pkg: Package): string | undefined =>
  pkg.units.flatMap(({ placement }) => (placement.ok && DEV_ONLY_KINDS.has(placement.kind) ? [placement.kind] : []))[0];

/** C9: no package lists a dev-only one (tooling, testkit) as a runtime dependency. */
export function checkDevOnlyDependencies(root: string, units: readonly Unit[]): Finding[] {
  const packages = packagesOf(units);
  const packageFor = dependencyResolver(root, packages);
  const findings: Finding[] = [];
  for (const pkg of packages) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const [dependency, spec] of Object.entries(pkg.manifest[field] ?? {})) {
        const target = packageFor(dependencySource(dependency, spec), pkg.dir);
        const kind = target === undefined ? undefined : devOnlyKind(target);
        if (kind === undefined) continue;
        findings.push({
          check: "C9",
          rule: "dev-only-in-runtime-deps",
          file: `${pkg.dir}/package.json`,
          detail: `${field} lists ${dependency}, a dev-only ${kind} unit. Move it to devDependencies`,
        });
      }
    }
  }
  return findings;
}
