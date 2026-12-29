// pnpm run test:changed [--base <commit>] [--list] [--all]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import {
  isCallExpression,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isImportTypeNode,
  isNamedExports,
  isNamedImports,
  isNoSubstitutionTemplateLiteral,
  isStringLiteral,
  type Node,
  SyntaxKind,
} from "typescript/ast";
import { API } from "typescript/sync";
import { graph, packageOf } from "./ci-jobs.ts";

function changes(base?: string) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "pipe"] });
  process.chdir(git("rev-parse", "--show-toplevel").trimEnd());
  if (!base) {
    try {
      base = git("merge-base", "origin/main", "HEAD").trim();
    } catch {
      throw new Error("Cannot find a merge base with origin/main. Pass --base <commit>.");
    }
  }
  let diff: string;
  try {
    diff = git("diff", "--no-renames", "--name-only", "-z", "--end-of-options", base, "--");
  } catch {
    throw new Error(`Cannot compare with ${base}. Pass --base <commit>.`);
  }
  const added = git("ls-files", "-z", "--others", "--exclude-standard");
  return [...new Set((diff + added).split("\0").filter(Boolean))].sort();
}

const local = (file: string) =>
  file === "apps/cli/tests/terminal.live.ts" || /^(apps|packages|scripts)\/.*\.test\.ts$/.test(file);
const live = (file: string) =>
  /\.(postgres|live|conformance|sandbox)\.ts$/.test(file) ||
  /^(deploy\/local|images)\/test\/.*\.test\.\w+$/.test(file) ||
  /\/tests\/(ship-storage\/)?(postgres|nats)\.ts$/.test(file);

/** More test files than this take too long beside other agents. Then only those next to the change run here. */
const LIMIT = 30;

/** Static imports and exports carry names. A loader call can use the whole module. */
function imports(api: API, file: string, load: (path: string, imported?: string, exported?: string) => void) {
  const text = readFileSync(file, "utf8");
  if (!/\.[cm]?[jt]s$/.test(file)) return text;
  const reader = /\/(tests?|testkit)\/|^scripts\//.test(file) || /\bnode:fs\b/.test(text);
  const body: string[] = [];
  const stars: string[] = [];
  const parsed = api.createSourceFile(file, text);
  const source = parsed.sourceFile;
  parsed.dispose();
  for (const statement of source.statements) {
    if (isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)) {
      const path = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (clause?.phaseModifier === SyntaxKind.TypeKeyword) continue;
      if (clause?.name) load(path, "default");
      const bindings = clause?.namedBindings;
      if (bindings && isNamedImports(bindings)) {
        if (!bindings.elements.length) load(path);
        for (const item of bindings.elements) if (!item.isTypeOnly) load(path, (item.propertyName ?? item.name).text);
      } else if (bindings || !clause) load(path);
    } else if (isExportDeclaration(statement)) {
      const path = statement.moduleSpecifier;
      if (statement.isTypeOnly || !path || !isStringLiteral(path)) continue;
      const clause = statement.exportClause;
      if (clause && isNamedExports(clause)) {
        for (const item of clause.elements)
          if (!item.isTypeOnly) load(path.text, (item.propertyName ?? item.name).text, item.name.text);
      } else if (clause) load(path.text);
      else stars.push(path.text);
    } else if (reader) body.push(statement.getText(source));
  }
  // A single star passes a known name through. Several stars can compete for it.
  for (const path of stars) load(path, "", stars.length === 1 ? "*" : "");
  let reads = body.join("\n");
  // These two are slow, and hold paths from the root of the repository only as examples and as expected output.
  if (["scripts/ci-jobs.test.ts", "packages/tooling/boundaries/tests/imports.test.ts"].includes(file))
    reads = reads.replace(/(?<![\w./-])(?:apps|packages|scripts|deploy|images)\/[\w./-]+/g, "");
  function dynamic(node: Node): void {
    // Keep imports inside strings that a test runs in another process.
    if (isImportTypeNode(node)) reads = reads.replace(node.getText(source), "");
    if (
      isCallExpression(node) &&
      (node.expression.kind === SyntaxKind.ImportKeyword ||
        (isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      const arg = node.arguments[0];
      if (arg && (isStringLiteral(arg) || isNoSubstitutionTemplateLiteral(arg))) load(arg.text);
    }
    node.forEachChild(dynamic);
  }
  if (/\b(import|require)\s*\(/.test(text)) dynamic(source);
  for (const [, name] of reads.matchAll(/\b(?:from|import|require)\s*\(?\s*["'`](@[\w./-]+)["'`]/g))
    if (name) load(name);
  return reads;
}

type Edge = { file: string; imported: string; exported: string };

/** Walk from the tests once, recording who imports each file. Empty names mean the whole file. */
function usersOf(repo: ReturnType<typeof graph>, tests: string[], changed: string[], deleted: Set<string>) {
  const users = new Map<string, Edge[]>();
  const pending = new Set(tests);
  const api = new API({ cwd: process.cwd() });
  try {
    for (const file of pending) {
      if (deleted.has(file)) continue;
      const folder = dirname(file);
      function link(target: string, imported = "", exported = "") {
        if (target === file || !repo.files.has(target)) return;
        const edges = users.get(target) ?? [];
        edges.push({ file, imported, exported });
        users.set(target, edges);
        if (/\.[cm]?[jt]s$/.test(target)) pending.add(target);
      }
      function load(specifier: string, imported = "", exported = "") {
        const path = specifier.split(/[?#]/)[0] ?? "";
        if (path.startsWith(".")) link(join(folder, path), imported, exported);
        else {
          const entry = repo.names.get(path);
          if (entry && repo.files.has(entry)) link(entry, imported, exported);
          else if (path.startsWith("@acharapakha/factory-"))
            for (const target of repo.named(path, folder, true)) link(target);
        }
      }

      const body = imports(api, file, load);
      const joins = body.match(/\b(?:join|resolve)\s*\([^()]*\)/g) ?? [];
      const text = [body, ...joins.map((call) => call.replace(/["'`]\s*,\s*["'`]/g, "/"))].join("\n");
      const bases = new Set([folder, repo.unitOf(file) ?? folder]);
      if (joins.some((call) => /\(\s*packages\s*,/i.test(call))) bases.add("packages");
      const paths = new Set([...bases].flatMap((base) => repo.named(text, base, true, "reader")));
      const starts = /\b(exec|spawn|fork|Worker|import)\w*\s*\(/.test(body);
      for (const path of paths) {
        if (repo.files.has(path)) {
          // Reading a file does not run its imports. Starting a program can.
          if (changed.includes(path) || (starts && !local(path) && !live(path))) link(path);
          continue;
        }
        for (const change of changed) {
          if (!change.startsWith(`${path}/`)) continue;
          // A folder alone can name a set of fixtures, but says little about a source file or charter.
          if (/\.(md|txt|[cm]?[jt]s)$/.test(change) && !body.includes(basename(change))) continue;
          link(change);
        }
      }
      const cwd = packageOf(file) ?? ".";
      for (const change of changed) if (dirname(change) === cwd && body.includes(basename(change))) link(change);
      link(`${file}.snapshot`);
    }
  } finally {
    api.close();
  }
  return users;
}

function choose(changed: string[], all: boolean) {
  const deleted = new Set(changed.filter((file) => !existsSync(file)));
  const repo = graph([...deleted]);
  const tests = [...repo.files]
    .filter(
      (path) =>
        !deleted.has(path) && !path.startsWith("packages/tooling/boundaries/fixtures/") && (local(path) || live(path)),
    )
    .sort();
  const reasons = new Map<string, string>();
  const near = new Set(changed);
  if (all) {
    for (const test of tests) reasons.set(test, `--all -> ${test}`);
  } else if (changed.length) {
    const users = usersOf(repo, tests, changed, deleted);
    const owners = new Set(changed.map(packageOf));
    for (const file of changed)
      for (const user of users.get(file) ?? []) if (owners.has(packageOf(user.file))) near.add(user.file);
    const queue = changed.map((file) => ({ file, name: "", reason: file }));
    const seen = new Set<string>();
    // Breadth first from every change keeps the first reason the shortest one.
    for (const { file, name, reason } of queue) {
      const key = `${file}\0${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!reasons.has(file)) reasons.set(file, reason);
      for (const edge of users.get(file) ?? []) {
        if (name && edge.imported && name !== edge.imported) continue;
        const next = edge.exported === "*" ? name : edge.exported;
        queue.push({ file: edge.file, name: next, reason: `${reason} -> ${edge.file}` });
      }
    }
    const broad: string[] = [];
    for (const file of changed) {
      if (/\.(md|txt)$/.test(file)) continue;
      const config = /(^|\/)((package|tsconfig[\w.-]*)\.json|pnpm-lock\.yaml)$/.test(file);
      const unknown = /(\/tests\/|\.[cm]?[jt]s$)/.test(file) && !local(file) && !live(file) && !users.has(file);
      if (!config && !unknown && /^(apps|packages|docs|deploy|images|scripts)\//.test(file)) continue;
      const owner = packageOf(file);
      if (!owner || !tests.some((test) => packageOf(test) === owner)) broad.push(file);
      else
        for (const test of tests)
          if (packageOf(test) === owner && !reasons.has(test)) reasons.set(test, `${file} (whole package) -> ${test}`);
    }
    if (broad.length) console.log(`${broad.join(", ")} can affect everything. CI runs it all.`);
  }
  const selected = tests.filter((test) => reasons.has(test));
  const skipped = selected.filter((test) => !local(test));
  if (skipped.length) console.log(`CI runs these: ${skipped.join(", ")}`);
  let here = selected.filter(local);
  if (!all && here.length > LIMIT) {
    const reached = here.length;
    here = here.filter((test) => near.has(test));
    console.log(
      `The change reaches ${reached} local test files. ${reached - here.length} are left out: CI runs those of the changed packages now, the others in its next full run.`,
    );
  }
  return here.map((file) => ({ file, reason: reasons.get(file) }));
}

function run(cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status === 0;
}

function main() {
  const { values } = parseArgs({
    options: { base: { type: "string" }, list: { type: "boolean" }, all: { type: "boolean" } },
  });
  const changed = changes(values.base);
  const selected = choose(changed, !!values.all);
  // The packs share their tests with contracts and domain. Check each changed pack first.
  const packs = ["pack-core", "pack-ticket"].filter((pack) => {
    const dir = `packages/packs/${pack}`;
    return (
      (values.all && existsSync(dir)) || changed.some((path) => path.startsWith(`${dir}/`) && !path.endsWith(".md"))
    );
  });
  if (!selected.length && !packs.length) return console.log("No local tests selected.");
  if (values.list) {
    for (const pack of packs) console.log(`check-pack ../packs/${pack}`);
    for (const { reason } of selected) console.log(reason);
    return;
  }
  for (const pack of packs) run("packages/contracts", "scripts/cli.ts", "check-pack", `../packs/${pack}`);
  const groups = Map.groupBy(selected, ({ file }) => packageOf(file) ?? ".");
  for (const [cwd, tests] of groups) {
    if (cwd === "packages/platform" && !run(cwd, "scan/scripts/fetch-gitleaks.ts")) continue;
    // Node would use all processors but one, and other agents test at the same time.
    run(
      cwd,
      "--test",
      "--test-concurrency=4",
      "--test-timeout=600000",
      "--test-force-exit",
      ...tests.map(({ file }) => relative(cwd, file)),
    );
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : String(error));
  process.exitCode = 1;
}
