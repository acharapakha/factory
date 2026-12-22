import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { field, identifierName, parse, stringValue, typeOf, unwrap } from "./ast.ts";
import { validCharters } from "./charter.ts";
import type { Finding, Rule } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C8: a server app registers and binds; it holds no logic and exports nothing. Its code is
 * `src/main.ts` and `src/bindings/*.ts`, nothing else, and its package exports nothing. A
 * client app (one whose charter lists `bin`) is exempt: C3 limits what it may import.
 */

/** Files a server app may hold besides its code, by path from the app's folder. */
const PACKAGE_FILES = ["CHARTER.md", "README.md", "package.json", "tsconfig.json"];
/** Git-ignored folders at the app's root: installed packages and build output derived from src/. */
const IGNORED = ["node_modules", "dist", ".turbo"];

const MAIN = "src/main.ts";
const isBinding = (rel: string): boolean => /^src\/bindings\/[^/]+\.ts$/.test(rel) && !rel.endsWith(".d.ts");
const isCode = (rel: string): boolean => rel === MAIN || isBinding(rel);
const isTest = (rel: string): boolean => rel.startsWith("tests/");

/** Every file under the app, by path from the app's folder; a symlink is returned, never followed. */
function appFiles(root: string, dir: string): { rel: string; link: boolean }[] {
  const files: { rel: string; link: boolean }[] = [];
  const walk = (rel: string): void => {
    const stat = lstatSync(join(root, dir, rel));
    if (stat.isSymbolicLink()) files.push({ rel, link: true });
    else if (stat.isDirectory())
      for (const entry of readdirSync(join(root, dir, rel)).sort()) {
        const child = rel === "" ? entry : `${rel}/${entry}`;
        if (rel === "" && IGNORED.includes(entry)) continue;
        walk(child);
      }
    else files.push({ rel, link: false });
  };
  walk("");
  return files;
}

/** Why a top-level statement exports something, or undefined. `export {}` exports nothing. */
function exportOf(node: unknown): string | undefined {
  switch (typeOf(node)) {
    case "ExportDeclaration":
    case "ExportDefaultDeclaration":
    case "ExportDefaultExpression":
    case "ExportAllDeclaration":
    case "TsExportAssignment":
    case "TsNamespaceExportDeclaration":
      return "has an export";
    case "ExportNamedDeclaration": {
      const specifiers = field(node, "specifiers");
      return Array.isArray(specifiers) && specifiers.length === 0 && field(node, "source") == null
        ? undefined
        : "has an export";
    }
    case "TsImportEqualsDeclaration":
      return field(node, "isExport") === true ? "has an export" : undefined;
    default:
      return undefined;
  }
}

/** True for `module.exports …` and `exports.x …` targets. */
function isCommonJsExport(target: unknown): boolean {
  let current = unwrap(target);
  while (typeOf(current) === "MemberExpression") {
    const object = unwrap(field(current, "object"));
    const property = field(current, "property");
    if (identifierName(object) === "module" && identifierName(property) === "exports") return true;
    current = object;
  }
  return identifierName(current) === "exports";
}

/** The C8 findings of one parsed code file of a server app. */
function analyse(app: string, rel: string, body: readonly unknown[]): Finding[] {
  const findings: Finding[] = [];
  const file = `${app}/${rel}`;
  const add = (rule: Rule, detail: string): void => {
    if (!findings.some((f) => f.rule === rule && f.detail === detail))
      findings.push({ check: "C8", rule, file, detail });
  };
  const fromSrc = (specifier: string): void => {
    if (!specifier.startsWith(".")) return;
    const target = posix.normalize(posix.join(posix.dirname(rel), specifier));
    if (!isCode(target))
      add(
        "app-extra-module",
        `imports ${specifier}, which is not src/main.ts or src/bindings/*.ts. Move the logic to a feature or domain and import its entry point`,
      );
  };
  for (const node of body) {
    // Bindings export what main.ts calls; main.ts, the process itself, exports nothing.
    const why = rel === MAIN ? exportOf(node) : undefined;
    if (why !== undefined)
      add("app-exports", `${why}. A server app exports nothing: expose behaviour from a feature's entry point`);
    const source = stringValue(field(node, "source"));
    if (source !== undefined) fromSrc(source);
  }
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type = typeOf(node);
    if (rel === MAIN && type === "AssignmentExpression" && isCommonJsExport(field(node, "left")))
      add("app-exports", "assigns to module.exports or exports. A server app exports nothing");
    if (type === "CallExpression") {
      const callee = unwrap(field(node, "callee"));
      const args = field(node, "arguments");
      const first = Array.isArray(args) ? stringValue(field(args[0], "expression")) : undefined;
      if ((typeOf(callee) === "Import" || identifierName(callee) === "require") && first !== undefined) fromSrc(first);
    }
    if (type === "TsExternalModuleReference") {
      const specifier = stringValue(field(node, "expression"));
      if (specifier !== undefined) fromSrc(specifier);
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(body);
  return findings;
}

/** C8 over every server app: its file tree, its exports and its package manifest. */
export function checkApps(root: string, units: readonly Unit[]): Finding[] {
  const charters = validCharters(root, units);
  const findings: Finding[] = [];
  for (const unit of units) {
    if (!unit.placement.ok || unit.placement.kind !== "app") continue;
    // A client app declares the commands it ships; an app whose charter C1 rejects counts as a server app.
    if ((charters.get(unit.dir)?.bin ?? []).length > 0) continue;
    const add = (rule: Rule, file: string, detail: string): void => {
      findings.push({ check: "C8", rule, file, detail });
    };
    const files = appFiles(root, unit.dir);
    if (!files.some((f) => f.rel === MAIN && !f.link))
      add("app-no-main", `${unit.dir}/${MAIN}`, "a server app starts from src/main.ts, and there is none. Add it");
    for (const { rel, link } of files) {
      const file = rel === "" ? unit.dir : `${unit.dir}/${rel}`;
      if (link) {
        add("app-unanalysable", file, "is a symlink, so C8 cannot tell what code it holds. Replace it with the file");
        continue;
      }
      if (PACKAGE_FILES.includes(rel) || isTest(rel)) continue;
      if (!isCode(rel)) {
        add(
          "app-extra-module",
          file,
          "is neither src/main.ts nor src/bindings/*.ts. A server app only registers and binds: move the logic to a feature or domain",
        );
        continue;
      }
      let body: readonly unknown[];
      try {
        body = parse(file, readFileSync(join(root, file), "utf8"));
      } catch (error) {
        add(
          "app-unanalysable",
          file,
          `does not parse (${error instanceof Error ? error.message.split("\n")[0] : String(error)}), so C8 cannot check it. Fix the syntax`,
        );
        continue;
      }
      findings.push(...analyse(unit.dir, rel, body));
    }
    const manifestPath = `${unit.dir}/package.json`;
    // A symlinked manifest is reported above; one C8 cannot read fails closed.
    if (files.some((f) => f.rel === "package.json" && f.link)) continue;
    let manifest: unknown;
    try {
      manifest = JSON.parse(readFileSync(join(root, manifestPath), "utf8"));
    } catch {
      add("app-unanalysable", manifestPath, "cannot be read as JSON, so C8 cannot tell what the app exports. Fix it");
      continue;
    }
    for (const key of ["exports", "main", "module", "types", "bin"]) {
      if (field(manifest, key) !== undefined)
        add(
          "app-exports",
          manifestPath,
          `has "${key}". A server app exports nothing${key === "bin" ? "; a client app lists bin in its charter" : ""}. Remove it`,
        );
    }
  }
  return findings;
}
