import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

/** These machines supply generated schemas outside the contracts package. */
export const CONTRACT_PATHS = [
  "packages/contracts",
  "packages/domain/work/machines/item.machine.json",
  "packages/domain/work/machines/stage_traversal.machine.json",
  "packages/domain/work/machines/task.machine.json",
  "packages/domain/runs/machines/run.machine.json",
] as const;

const CLIENT_FIXED_PATHS = [
  "LICENSE",
  "pnpm-lock.yaml",
  "tsconfig.base.json",
  "packages/contracts/client",
  "packages/contracts/client-release.json",
  "packages/contracts/documents/openapi.public.v1.json",
  "packages/contracts/fixtures/clients/board-cases.json",
  "packages/contracts/generated",
  "packages/contracts/http",
  "packages/contracts/package.json",
  "packages/contracts/schemas",
  "packages/contracts/scripts/client-types.json",
  "packages/contracts/settings",
  "packages/contracts/tsconfig.json",
] as const;

function publicExamplePaths(root: string, readText: (path: string) => string | undefined): string[] {
  const openapi = readText(join(root, "packages/contracts/documents/openapi.public.v1.json"));
  const validators = readText(join(root, "packages/contracts/documents/schema-validators.ts"));
  if (openapi === undefined || validators === undefined) return [];
  let components: Record<string, unknown>;
  try {
    const parsed = JSON.parse(openapi) as { components?: { schemas?: Record<string, unknown> } };
    components = parsed.components?.schemas ?? {};
  } catch {
    return [];
  }
  const paths: string[] = [];
  for (const [, family, name, major] of validators.matchAll(/"urn:factory:([^:"]+):([^:"]+):(\d+)":/g)) {
    if (family && name && major && Object.hasOwn(components, `${name}_v${major}`)) {
      paths.push(`packages/contracts/fixtures/valid/${family}/${name}`);
    }
  }
  return paths;
}

const WORKSPACE_ENTRIES: Readonly<Record<string, string>> = {
  "@acharapakha/factory-contracts/kernel": "packages/contracts/kernel/src/index.ts",
  "@acharapakha/factory-contracts/sdk": "packages/contracts/src/sdk.ts",
  "@acharapakha/factory-contracts/words": "packages/contracts/src/words/index.ts",
};

function defaultReadText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

const STATEMENT =
  /^[ \t]*(?:import|export)\s+(type\s+)?(?:(\*(?:\s+as\s+\w+)?|[\w*\s,]+|\{[^}]*\}|[\w$]+\s*,\s*\{[^}]*\})\s+from\s+)?["']([^"']+)["']/gm;
const ONLY_TYPE_BRACES =
  /^\{\s*type\s+[\w$]+(?:\s+as\s+[\w$]+)?(?:\s*,\s*type\s+[\w$]+(?:\s+as\s+[\w$]+)?)*\s*,?\s*\}$/;

function specifiersIn(source: string, includeTypes: boolean): string[] {
  const uncommented = source.replace(/^[ \t]*\/\/.*$/gm, "");
  const found: string[] = [];
  for (const [, typeKeyword, bindings, specifier] of uncommented.matchAll(STATEMENT)) {
    if (!specifier) continue;
    const typeOnly = Boolean(typeKeyword) || (bindings !== undefined && ONLY_TYPE_BRACES.test(bindings.trim()));
    if (typeOnly && !includeTypes) continue;
    found.push(specifier);
  }
  const forDynamic = includeTypes
    ? uncommented
    : uncommented
        .replace(/\btypeof\s+import\(\s*["'][^"']+["']\s*\)/g, "")
        .replace(/^[ \t]*(?:export\s+)?type\s+[\w$]+[^;\n]*\bimport\(\s*["'][^"']+["']\s*\)/gm, "");
  for (const [, specifier] of forDynamic.matchAll(/(?<![.\w$])import\(\s*["']([^"']+)["']\s*\)/g)) {
    if (specifier) found.push(specifier);
  }
  return found;
}

function walkImports(
  root: string,
  entries: readonly string[],
  includeTypes: boolean,
  readText: (path: string) => string | undefined,
): Set<string> {
  const paths = new Set<string>();
  const visited = new Set<string>();
  const toRepoPath = (abs: string) => relative(root, abs).split(sep).join("/");

  function visit(abs: string, explicit: boolean) {
    const rel = toRepoPath(abs);
    if (rel.startsWith("..") || rel.startsWith("packages/contracts/generated/")) return;
    if (explicit) paths.add(rel);
    const visitKey = `${includeTypes ? "types" : "runtime"}:${rel}`;
    if (visited.has(visitKey)) return;
    visited.add(visitKey);
    const source = readText(abs);
    if (source === undefined) return;
    paths.add(rel);
    if (rel.endsWith(".json")) return;
    for (const specifier of specifiersIn(source, includeTypes)) {
      const mapped = WORKSPACE_ENTRIES[specifier];
      if (mapped) {
        visit(resolve(root, mapped), true);
        continue;
      }
      if (!specifier.startsWith(".")) continue;
      const target = resolve(dirname(abs), specifier);
      if (/\.(?:ts|json)$/.test(specifier)) {
        visit(target, true);
      } else if (specifier.endsWith(".js")) {
        visit(target, false);
        visit(`${target.slice(0, -3)}.ts`, true);
      } else {
        for (const suffix of [".ts", ".js", "/index.ts", "/index.js"]) visit(`${target}${suffix}`, false);
      }
    }
  }

  for (const entry of entries) visit(resolve(root, entry), true);
  return paths;
}

/** Repository-relative files and folders that affect the built client package or its release comparison. */
export function clientPackagePaths(
  root = ROOT,
  readText: (path: string) => string | undefined = defaultReadText,
): string[] {
  return [
    ...new Set([
      ...CLIENT_FIXED_PATHS,
      ...publicExamplePaths(root, readText),
      ...walkImports(root, ["packages/contracts/src/sdk.ts", "packages/contracts/src/words/index.ts"], true, readText),
      ...walkImports(root, ["scripts/apple-words.ts", "packages/contracts/scripts/client-package.ts"], false, readText),
    ]),
  ].sort();
}

export function touchesAny(changed: readonly string[], targets: readonly string[]): boolean {
  return changed.some((file) => targets.some((target) => file === target || file.startsWith(`${target}/`)));
}

export interface GitResult {
  readonly status: number | null;
  readonly stdout: string;
}

export interface CheckChangedContractsOptions {
  readonly root?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly readText?: (path: string) => string | undefined;
  readonly stderr?: (line: string) => void;
  readonly git?: (args: readonly string[], cwd: string) => GitResult;
  readonly pnpm?: (args: readonly string[], cwd: string, env: NodeJS.ProcessEnv) => number;
}

function defaultGit(args: readonly string[], cwd: string): GitResult {
  const { status, stdout } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status, stdout: stdout ?? "" };
}

function defaultPnpm(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): number {
  const { status } = spawnSync("pnpm", args, { cwd, env, stdio: "inherit" });
  return status ?? 1;
}

export function checkChangedContracts({
  root = ROOT,
  env = process.env,
  readText = defaultReadText,
  stderr = (line) => console.error(line),
  git = defaultGit,
  pnpm = defaultPnpm,
}: CheckChangedContractsOptions = {}): number {
  // The factory supplies the pinned starting revision. For manual runs, use the same default as compat.
  const resolved = env.BASE
    ? git(["rev-parse", "--verify", "--end-of-options", `${env.BASE}^{commit}`], root)
    : git(["merge-base", "HEAD", "origin/main"], root);
  const base = resolved.status === 0 ? resolved.stdout.trim() : "";
  if (!base) {
    stderr(
      "Cannot find the starting commit for contract checks. Set BASE to the starting commit and rerun pnpm run check:changed.",
    );
    return 1;
  }

  const diff = git(["diff", "--name-only", "--no-renames", "-z", base, "--"], root);
  if (diff.status !== 0) return 1;
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"], root);
  if (untracked.status !== 0) return 1;
  const changed = [...diff.stdout.split("\0"), ...untracked.stdout.split("\0")].filter(Boolean);
  if (changed.length === 0) return 0;

  const touchesContracts = touchesAny(changed, CONTRACT_PATHS);
  const touchesClient = touchesAny(changed, clientPackagePaths(root, readText));
  if (!touchesContracts && !touchesClient) return 0;

  let status = 0;
  if (touchesClient) {
    const { GH_TOKEN: _, CLIENT_ARCHIVE: __, ...withoutLogin } = env;
    const clientEnv: NodeJS.ProcessEnv = { ...withoutLogin, NODE_USE_ENV_PROXY: "1" };
    const code = pnpm(
      ["--filter", "@acharapakha/factory-contracts", "client-package", "check", "--allow-unfetched"],
      root,
      clientEnv,
    );
    if (code !== 0) status = code;
  }
  if (touchesContracts) {
    const contractsDir = join(root, "packages/contracts");
    const checkCode = pnpm(["run", "check"], contractsDir, env);
    if (checkCode !== 0) status = checkCode;
    const compatCode = pnpm(["run", "compat", "--base", base, "--allow-missing-oasdiff"], contractsDir, env);
    if (compatCode !== 0) status = compatCode;
  }
  return status;
}

if (import.meta.main) {
  process.exitCode = checkChangedContracts();
}
