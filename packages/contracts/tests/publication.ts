import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeBaselines } from "../scripts/baseline.ts";
import { compatCheck } from "../scripts/compat.ts";

export function publishBaseline(dir: string) {
  return writeBaselines(dir, (value) => JSON.stringify(value, null, 2));
}

// The command boundary reads a committed tree independently of later working-tree edits.
type Snapshot = Map<string, string>;
const revisions = new Map<string, Snapshot[]>();
export function snapshot(dir: string) {
  const files: Snapshot = new Map();
  for (const part of ["published", "documents"]) {
    const root = join(dir, part);
    if (existsSync(root))
      for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
          const path = join(entry.parentPath, entry.name);
          files.set(path.slice(dir.length + 1), readFileSync(path, "utf8"));
        }
      }
  }
  revisions.set(dir, [files, ...(revisions.get(dir) ?? [])]);
}
export function forget(dir: string) {
  revisions.delete(dir);
}
export function compare(dir: string, baseRef = "HEAD", oasdiffBin = "oasdiff") {
  const reports: string[] = [];
  let comparisons = 0;
  const prefix = dir.endsWith("/packages/contracts") ? "packages/contracts/" : "";
  let files: Snapshot | undefined;
  const findings = compatCheck(
    dir,
    { baseRef, oasdiffBin },
    (line) => reports.push(line),
    (bin, args) => {
      const ok = (stdout: string) => ({ stdout, stderr: "", status: 0 });
      const missing = { stdout: "", stderr: "missing", status: 1 };
      if (bin === "oasdiff") {
        if (args[0] === "--version") return ok("oasdiff version 1.46.0");
        comparisons++;
        return ok("");
      }
      if (bin !== "git") return missing;
      if (args[2] === "rev-parse") {
        if (args[3] === "--show-prefix") return ok(`${prefix}\n`);
        const ref = args[4];
        if (ref !== "HEAD^{commit}" && ref !== "HEAD^1^{commit}") return missing;
        files = revisions.get(dir)?.[ref === "HEAD^{commit}" ? 0 : 1];
        return files ? ok("rev") : missing;
      }
      const root = `rev:${prefix}`;
      if (!files || !args.at(-1)?.startsWith(root)) return missing;
      const published = [...files.keys()]
        .filter((file) => file.startsWith("published/"))
        .map((file) => file.slice("published/".length));
      switch (args[2]) {
        case "ls-tree":
          return ok(
            args.at(-1) === root ? (published.length ? "published\0" : "schemas\0") : `${published.join("\0")}\0`,
          );
        case "show": {
          const value = files.get(args[3]?.slice(root.length) ?? "");
          return value === undefined ? missing : ok(value);
        }
        default:
          throw new Error("unexpected command");
      }
    },
  );
  return { findings, comparisons, code: findings.length ? 1 : 0, err: reports.join("\n") };
}
