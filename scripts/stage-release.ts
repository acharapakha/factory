import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writeBuild } from "../deploy/local/build.ts";

function installDependencies(cwd: string): void {
  // The root prepare script registers Git hooks in a checkout, which a release does not have.
  execFileSync("pnpm", ["install", "--frozen-lockfile"], {
    cwd,
    env: { ...process.env, CI: "true" },
    stdio: "inherit",
  });
}

/** Stage the current commit in an existing empty directory. */
export function stageRelease(
  destination: string,
  {
    checkout = process.cwd(),
    install = installDependencies,
    git = (...args: string[]) =>
      execFileSync("git", ["--no-replace-objects", ...args], { cwd: checkout, maxBuffer: Infinity }),
  }: { git?: (...args: string[]) => Buffer; checkout?: string; install?: (folder: string) => void } = {},
): void {
  const folder = resolve(destination);
  if (readdirSync(folder).length > 0) throw new Error("The release destination is not empty.");

  const commit = git("rev-parse", "--verify", "HEAD").toString().trim();
  if (git("status", "--porcelain", "--untracked-files=no").length > 0)
    throw new Error("The checkout has uncommitted changes.");

  const tree = new TextDecoder("utf-8", { fatal: true }).decode(git("ls-tree", "-rz", "--full-tree", commit));
  for (const entry of tree.split("\0")) {
    if (!entry) continue;
    const tab = entry.indexOf("\t");
    const [mode, type, object] = entry.slice(0, tab).split(" ");
    const path = entry.slice(tab + 1);
    if (path.split("/").some((part) => !part || part === "." || part === ".." || part.toLowerCase() === ".git"))
      throw new Error(`Invalid release path: ${path}`);
    if (!object || type !== "blob" || (mode !== "100644" && mode !== "100755" && mode !== "120000"))
      throw new Error(`Unsupported release entry: ${path} (${mode})`);

    const target = join(folder, path);
    const contents = git("cat-file", "blob", object);
    mkdirSync(dirname(target), { recursive: true });
    if (mode === "120000") symlinkSync(contents, target);
    else writeFileSync(target, contents, { flag: "wx", mode: mode === "100755" ? 0o755 : 0o644 });
  }
  install(folder);
  writeBuild(folder, commit);
}

if (import.meta.main) {
  const [destination, ...extra] = process.argv.slice(2);
  if (!destination || extra.length > 0) {
    console.error("Usage: node scripts/stage-release.ts <empty folder>");
    process.exitCode = 2;
  } else {
    try {
      stageRelease(destination);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
