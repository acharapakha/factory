import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { writeBaselines } from "../scripts/baseline.ts";
import { type Finding, formatFinding } from "../scripts/checks.ts";
import { compatCheck } from "../scripts/compat.ts";

type Run = NonNullable<Parameters<typeof compatCheck>[3]>;

export function compatibilityFixture() {
  const bases = new Map<string, { prefix: string; snapshots: Map<string, string>[] }>();
  const programs = new Map<string, Run>();
  function commitAll(dir: string, _message: string, prefix = "") {
    const repo = bases.get(dir) ?? { prefix, snapshots: [] };
    const files = new Map<string, string>();
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      files.set(relative(dir, path), readFileSync(path, "utf8"));
    }
    repo.snapshots.push(files);
    bases.set(dir, repo);
  }
  function writeOasdiffStub(dir: string, logFile?: string, probeStatus = 0) {
    const bin = join(dir, "oasdiff-stub");
    programs.set(bin, (_bin, args) => {
      if (args[0] === "--version") return result("oasdiff version 1.46.0\n", probeStatus);
      if (logFile) appendFileSync(logFile, `${JSON.stringify(args)}\n`);
      return result("");
    });
    return bin;
  }
  const result = (stdout: string, status = 0) => ({ status, stdout, stderr: "" });
  const git: Run = (_bin, [flag, dir, command, ...args]) => {
    const repo = dir === undefined ? undefined : bases.get(dir);
    if (flag !== "-C" || repo === undefined) return result("", 128);
    if (command === "rev-parse") {
      if (args[0] === "--show-prefix") return result(`${repo.prefix}\n`);
      const index = repo.snapshots.length - (args[1] === "HEAD^1^{commit}" ? 2 : 1);
      return (args[1] === "HEAD^{commit}" || args[1] === "HEAD^1^{commit}") && index >= 0
        ? result(`${index}\n`)
        : result("", 128);
    }
    const target = args.at(-1) ?? "";
    const colon = target.indexOf(":");
    const files = repo.snapshots[Number(target.slice(0, colon))];
    if (!files || !target.slice(colon + 1).startsWith(repo.prefix)) return result("", 128);
    const path = target.slice(colon + 1 + repo.prefix.length);
    if (command === "show") {
      const file = files.get(path);
      return file === undefined ? result("", 128) : result(file);
    }
    if (command === "ls-tree") {
      const names =
        path === ""
          ? [...new Set([...files.keys()].map((name) => name.split("/")[0]))]
          : [...files.keys()].filter((name) => name.startsWith(`${path}/`)).map((name) => name.slice(path.length + 1));
      return result(names.map((name) => `${name}\0`).join(""));
    }
    throw new Error(`unexpected git command ${command}`);
  };

  function run(args: readonly string[], external?: Run) {
    const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
    const root = value("--root");
    if (root === undefined) throw new Error("compatibility fixture requires a root");
    let out = "";
    let err = "";
    let findings: readonly Finding[] = [];
    try {
      if (args[0] === "baseline") {
        writeBaselines(root, (data) => JSON.stringify(data));
      } else {
        const baseRef = value("--base");
        const oasdiffBin = value("--oasdiff");
        const json = args.includes("--json");
        findings = compatCheck(
          root,
          {
            ...(baseRef === undefined ? {} : { baseRef }),
            ...(oasdiffBin === undefined ? {} : { oasdiffBin }),
            allowMissingOasdiff: args.includes("--allow-missing-oasdiff"),
          },
          (line) => {
            if (json) err += `${line}\n`;
            else out += `${line}\n`;
          },
          (bin, argv, options) => {
            if (bin === "git") return git(bin, argv, options);
            const program = programs.get(bin);
            if (program) return program(bin, argv, options);
            if (external) return external(bin, argv, options);
            if (bin === "/usr/bin/false") return result("", 1);
            if (bin === "/usr/bin/true") return result("");
            if (bin === process.execPath) return result("v24.0.0\n");
            return { ...result("", 1), error: Object.assign(new Error(`missing ${bin}`), { code: "ENOENT" }) };
          },
        );
        if (!json) out += findings.map(formatFinding).join("\n");
      }
      return { code: Number(findings.length > 0), findings, out, err };
    } catch (error) {
      return { code: 2, findings, out, err: String(error) };
    }
  }

  return { commitAll, writeOasdiffStub, run, forget: (dir: string) => bases.delete(dir) };
}
