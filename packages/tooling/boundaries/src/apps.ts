import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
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
/**
 * Git-ignored folders at the app's root: installed packages and build output derived from src/.
 * Not read: code reaches them only by a relative import, which C8 reports, or by a package name,
 * which the import rules govern.
 */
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

/**
 * The Node built-ins a server app may import (with or without `node:`, subpaths included). Any
 * other built-in (`test`, `vm`, `repl`, `inspector`, `wasi`, ...) can run code beyond the app's own.
 */
const BUILTINS: ReadonlySet<string> = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "crypto",
  "diagnostics_channel",
  "dns",
  "dns/promises",
  "events",
  "fs",
  "fs/promises",
  "http",
  "http2",
  "https",
  "module",
  "net",
  "os",
  "path",
  "path/posix",
  "path/win32",
  "perf_hooks",
  "process",
  "querystring",
  "stream",
  "stream/promises",
  "string_decoder",
  "timers",
  "timers/promises",
  "tls",
  "url",
  "util",
  "util/types",
  "worker_threads",
  "zlib",
]);

/** Modules that start or load code, each with the only names a server app may import from it. */
const STARTERS: Readonly<Record<string, readonly string[]>> = {
  child_process: ["fork"],
  worker_threads: ["Worker", "isMainThread", "parentPort", "workerData", "threadId"],
  module: ["createRequire"],
  cluster: [],
};

/** The C8 findings of one parsed code file of a server app. */
function analyse(app: string, rel: string, body: readonly unknown[]): Finding[] {
  const findings: Finding[] = [];
  const file = `${app}/${rel}`;
  const add = (rule: Rule, detail: string): void => {
    if (!findings.some((f) => f.rule === rule && f.detail === detail))
      findings.push({ check: "C8", rule, file, detail });
  };
  const fromSrc = (specifier: string, loaded = false): void => {
    if (isBuiltin(specifier) && !BUILTINS.has(specifier.replace(/^node:/, ""))) {
      add(
        "app-extra-module",
        `imports ${specifier}, a Node built-in a server app may not use (it can run code, such as tests or scripts). Use only ${[...BUILTINS].join(", ")}`,
      );
      return;
    }
    if (loaded && Object.hasOwn(STARTERS, specifier.replace(/^node:/, ""))) {
      add(
        "app-extra-module",
        `loads ${specifier} at run time, which starts or loads code. Import what you need by name`,
      );
      return;
    }
    if (specifier.startsWith("#")) {
      add(
        "app-extra-module",
        `imports ${specifier}, a subpath import that maps to a file of the app. Import src/bindings/*.ts by relative path`,
      );
      return;
    }
    if (specifier.startsWith("/") || (specifier.includes(":") && !specifier.startsWith("node:"))) {
      add(
        "app-extra-module",
        `imports ${specifier}, an absolute path or URL, which can be any code. Import src/bindings/*.ts by relative path`,
      );
      return;
    }
    if (!specifier.startsWith(".")) return;
    const target = posix.normalize(posix.join(posix.dirname(rel), specifier));
    if (!isCode(target))
      add(
        "app-extra-module",
        `imports ${specifier}, which is not src/main.ts or src/bindings/*.ts. Move the logic to a feature or domain and import its entry point`,
      );
  };
  // Modules that start or load code: only these named imports, unrenamed, are allowed from them.
  const starters = new Map<string, string>();
  for (const node of body) {
    const source = stringValue(field(node, "source"));
    const module = source?.replace(/^node:/, "");
    if (module === undefined || !Object.hasOwn(STARTERS, module)) continue;
    if (typeOf(node) !== "ImportDeclaration" || field(node, "typeOnly") === true) {
      if (typeOf(node) !== "ImportDeclaration")
        add("app-extra-module", `re-exports ${source}, which starts or loads code. Import what you need by name`);
      continue;
    }
    const specifiers = field(node, "specifiers");
    for (const s of Array.isArray(specifiers) ? specifiers : []) {
      if (field(s, "isTypeOnly") === true) continue;
      const local = identifierName(field(s, "local"));
      const importedNode = field(s, "imported");
      const imported = importedNode == null ? local : (identifierName(importedNode) ?? stringValue(importedNode));
      if (
        typeOf(s) !== "ImportSpecifier" ||
        local === undefined ||
        imported !== local ||
        !STARTERS[module]?.includes(local)
      )
        add(
          "app-extra-module",
          `imports ${typeOf(s) === "ImportSpecifier" ? `${imported ?? "a name"}${imported === local ? "" : ` as ${local ?? ""}`}` : "the whole module"} from ${source}, which a server app may not use that way: only ${(STARTERS[module] ?? []).join(", ") || "nothing"}, by its own name`,
        );
      else starters.set(local, module);
    }
  }
  for (const node of body) {
    // Bindings export what main.ts calls; main.ts, the process itself, exports nothing.
    const why = rel === MAIN ? exportOf(node) : undefined;
    if (why !== undefined)
      add("app-exports", `${why}. A server app exports nothing: expose behaviour from a feature's entry point`);
    const source = stringValue(field(node, "source"));
    if (source !== undefined) fromSrc(source);
  }
  // Names bound to a module loader: `require` itself, or what `createRequire` returns.
  const loaders = new Set(["require"]);
  const isCreateRequire = (node: unknown): boolean => {
    const callee = unwrap(field(unwrap(node), "callee"));
    return typeOf(unwrap(node)) === "CallExpression" && starters.get(identifierName(callee) ?? "") === "module";
  };
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    if (typeOf(node) === "VariableDeclarator") {
      const name = identifierName(field(node, "id"));
      const init = field(node, "init");
      if (name !== undefined && (isCreateRequire(init) || loaders.has(identifierName(unwrap(init)) ?? "")))
        loaders.add(name);
    }
    for (const value of Object.values(node)) collect(value);
  };
  collect(body);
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
      if (
        rel === MAIN &&
        Array.isArray(args) &&
        args.some((arg) => {
          const value = unwrap(field(arg, "expression"));
          return (
            identifierName(value) === "exports" || (typeOf(value) === "MemberExpression" && isCommonJsExport(value))
          );
        })
      )
        add(
          "app-exports",
          "hands module.exports or exports to a call, which can export from it. A server app exports nothing",
        );
      if (typeOf(callee) === "Import" || loaders.has(identifierName(callee) ?? "") || isCreateRequire(callee)) {
        if (first !== undefined) fromSrc(first, true);
        else
          add(
            "app-unanalysable",
            "loads a module whose name is computed, so C8 cannot tell what code the app runs. Import it by a literal path",
          );
      }
    }
    if (type === "CallExpression" || type === "NewExpression") {
      const callee = identifierName(unwrap(field(node, "callee")));
      if (callee !== undefined && (callee === "fork" || callee === "Worker") && starters.has(callee)) {
        const args = field(node, "arguments");
        const first = unwrap(Array.isArray(args) ? field(args[0], "expression") : undefined);
        const literal = stringValue(first);
        const url =
          typeOf(first) === "NewExpression" && identifierName(field(first, "callee")) === "URL"
            ? field(first, "arguments")
            : undefined;
        const relative = Array.isArray(url) ? stringValue(field(url[0], "expression")) : undefined;
        const base = Array.isArray(url) ? unwrap(field(url[1], "expression")) : undefined;
        const fromFile =
          relative !== undefined &&
          Array.isArray(url) &&
          url.length === 2 &&
          typeOf(base) === "MemberExpression" &&
          typeOf(field(base, "object")) === "MetaProperty" &&
          identifierName(field(base, "property")) === "url";
        const target =
          literal !== undefined
            ? posix.normalize(literal)
            : fromFile
              ? posix.normalize(posix.join(posix.dirname(rel), relative))
              : undefined;
        if (Array.isArray(args) && args.length !== 1)
          add(
            "app-extra-module",
            `starts ${callee} with arguments beside its entry path, which can load other code (execArgv, env, argv). Pass the entry path alone`,
          );
        else if (target === undefined || !isCode(target))
          add(
            "app-extra-module",
            `starts ${callee ?? "a process"} with ${literal ?? relative ?? "a target C8 cannot read"}, which is not src/main.ts or src/bindings/*.ts. Start only those, by a literal path`,
          );
        for (const value of Object.values(node)) if (value !== field(node, "callee")) visit(value);
        return;
      }
    }
    if (type === "ImportDeclaration") return;
    if (type === "Identifier") {
      const name = identifierName(node);
      if (name !== undefined && (name === "fork" || name === "Worker") && starters.has(name))
        add("app-extra-module", `uses ${name} other than as a direct call or new, so C8 cannot tell what it starts`);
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

/**
 * The scripts a server app may have, each exactly: start the process from src/main.ts, typecheck,
 * and run the tests. Anything else (another file, a flag, a shell, NODE_OPTIONS) can run code
 * beyond src/main.ts, so it fails.
 */
const SCRIPTS: Readonly<Record<string, string>> = {
  start: "node src/main.ts",
  typecheck: "tsc -p tsconfig.json",
  test: "node --test --test-timeout=600000 --test-force-exit 'tests/**/*.test.ts'",
};

/** Why a package.json script is not on the allowlist, or undefined. */
function scriptProblem(name: string, script: unknown): string | undefined {
  const allowed = Object.hasOwn(SCRIPTS, name) ? SCRIPTS[name] : undefined;
  if (allowed !== undefined && script === allowed) return undefined;
  return `is ${JSON.stringify(script)}, which a server app may not run. A server app's scripts are exactly ${Object.entries(
    SCRIPTS,
  )
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ")}`;
}

/** The command names a manifest's `bin` ships, sorted; a string `bin` ships the package's own name. */
function shippedCommands(manifest: unknown, valid: (target: string) => boolean): string[] {
  const bin = field(manifest, "bin");
  const name = field(manifest, "name");
  if (typeof bin === "string" && typeof name === "string") return valid(bin) ? [name.replace(/^@[^/]+\//, "")] : [];
  if (typeof bin !== "object" || bin === null) return [];
  // A target that is not a file of the app ships nothing, so it grants no exemption.
  const entries = Object.entries(bin);
  return entries.every(([, target]) => typeof target === "string" && valid(target))
    ? entries.map(([command]) => command).sort()
    : [];
}

/** C8 over every server app: its file tree, its exports and its package manifest. */
export function checkApps(root: string, units: readonly Unit[]): Finding[] {
  const charters = validCharters(root, units);
  const findings: Finding[] = [];
  for (const unit of units) {
    if (!unit.placement.ok || unit.placement.kind !== "app") continue;
    const add = (rule: Rule, file: string, detail: string): void => {
      findings.push({ check: "C8", rule, file, detail });
    };
    const files = appFiles(root, unit.dir);
    const manifestPath = `${unit.dir}/package.json`;
    // A symlinked manifest is reported with the files; one C8 cannot read fails closed.
    let manifest: unknown;
    if (!files.some((f) => f.rel === "package.json" && f.link))
      try {
        manifest = JSON.parse(readFileSync(join(root, manifestPath), "utf8"));
      } catch {
        add("app-unanalysable", manifestPath, "cannot be read as JSON, so C8 cannot tell what the app ships. Fix it");
      }
    // A client app lists in its charter exactly the commands its package.json ships. An app whose
    // charter C1 rejects, or whose two lists differ, counts as a server app.
    const declared = [...(charters.get(unit.dir)?.bin ?? [])].sort();
    if (
      declared.length > 0 &&
      JSON.stringify(declared) ===
        JSON.stringify(
          shippedCommands(manifest, (target) => {
            const path = posix.normalize(target);
            return !path.startsWith("../") && !posix.isAbsolute(path) && files.some((f) => f.rel === path && !f.link);
          }),
        )
    )
      continue;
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
    if (manifest === undefined) continue;
    for (const key of ["exports", "main", "module", "types", "bin", "imports"]) {
      if (field(manifest, key) !== undefined)
        add(
          "app-exports",
          manifestPath,
          `has "${key}". A server app exports nothing${key === "bin" ? "; a client app lists the same bin in its charter" : ""}. Remove it`,
        );
    }
    const scripts = field(manifest, "scripts");
    if (typeof scripts === "object" && scripts !== null)
      for (const [name, script] of Object.entries(scripts)) {
        const why = scriptProblem(name, script);
        if (why !== undefined) add("app-extra-module", manifestPath, `script ${name} ${why}`);
      }
  }
  return findings;
}
