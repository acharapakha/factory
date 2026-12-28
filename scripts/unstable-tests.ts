// unstable-tests: names the tests that failed and passed on the same files.
// It compares the attempts and runs of the full run, whose jobs keep what scripts/test-results.ts wrote as artifacts named
// "tests-<attempt>-<job>", and prints Markdown:
//   node scripts/unstable-tests.ts     needs `gh` with `actions: read`; GITHUB_REPOSITORY names the repository
// It leaves out what nothing tells apart, such as two tests of one name in the same group of a file, and failed setups.
// The table is a hint for people and decides nothing. Tests that only sometimes exist, under a name that another test has
// at other times, can still be taken for one.

import { execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import type { Result } from "./test-results.ts";

export interface Run {
  readonly id: number;
  readonly tree: string | null;
  readonly attempt: number;
  readonly conclusion: string | null;
  readonly url: string;
}
/** What one attempt of a job left behind. */
export interface Tested {
  readonly job: string;
  readonly results: readonly Result[];
}
export interface Unstable extends Pick<Result, "file" | "path"> {
  readonly job: string;
  /** How often it failed. */
  readonly times: number;
  /** Where it failed. */
  readonly runs: ReadonlySet<Run>;
}

const keyOf = (job: string, { file, path }: Pick<Result, "file" | "path">, depth = path.length) =>
  JSON.stringify([job, file, path.slice(0, depth)]);

export function unstable(runs: readonly Run[], testedIn: (run: Run) => readonly Tested[]): Unstable[] {
  const found = new Map<string, Unstable>();
  for (const [tree, same] of Map.groupBy(runs, ({ tree }) => tree)) {
    // GitHub no longer knows the commit.
    if (!tree) continue;
    // Tested once, or never red. An attempt before the last one can have been red, whatever the run says now.
    const again = same.some(({ attempt }) => attempt > 1);
    if (!again && (same.length === 1 || same.every(({ conclusion }) => conclusion === "success"))) continue;
    const seen = new Map<string, { result: Result; run: Run; job: string }[]>();
    const shared = new Set<string>();
    for (const run of same)
      for (const { job, results } of testedIn(run)) {
        const here = new Set<string>();
        for (const result of results) {
          const key = keyOf(job, result);
          if (here.has(key)) shared.add(key);
          here.add(key);
          const own = JSON.stringify([key, result.source]);
          seen.set(own, [...(seen.get(own) ?? []), { result, run, job }]);
        }
      }
    for (const [key, all] of seen) {
      const failed = all.filter(({ result }) => result.passed === false);
      const [first] = failed;
      if (!first || !all.some(({ result }) => result.passed)) continue;
      // Two groups of one name hide each other's tests as well.
      if (first.result.path.some((_, at) => shared.has(keyOf(first.job, first.result, at + 1)))) continue;
      const before = found.get(key);
      const runs = new Set([...(before?.runs ?? []), ...failed.map(({ run }) => run)]);
      const { file, path } = first.result;
      found.set(key, { file, path, job: first.job, times: (before?.times ?? 0) + failed.length, runs });
    }
  }
  return [...found.values()].sort((a, b) => b.times - a.times);
}

/** A test's name can hold anything. In a code span it links and mentions nobody. */
const code = (text: string) =>
  `\`${text
    .replaceAll("`", "ˋ")
    .replaceAll("|", "¦")
    .replace(/\p{Cc}/gu, "�")}\``;

export function markdown(tests: readonly Unstable[], days: number): string {
  const lines = [`## Tests that failed and passed on the same files, last ${days} days`, ""];
  if (tests.length === 0) lines.push("None.");
  else {
    lines.push("| Failed | Test | File | Job | Runs |", "|---|---|---|---|---|");
    for (const { times, path, file, job, runs } of tests)
      lines.push(
        `| ${times} | ${path.map(code).join(" > ")} | ${code(file)} | ${code(job)} | ${[...runs].map(({ id, url }) => `[${id}](${url})`).join(", ")} |`,
      );
  }
  return `${lines.join("\n")}\n`;
}

/** Reads a folder with a folder for each artifact. */
export function read(folder: string): Tested[] {
  const jobs = Map.groupBy(globSync("tests-*/*.jsonl", { cwd: folder }), (file) => file.split(sep)[0] ?? "");
  return [...jobs].map(([artifact, files]) => ({
    job: artifact.replace(/^tests-\d+-/, ""),
    results: files.flatMap((file) =>
      readFileSync(join(folder, file), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line): Result => JSON.parse(line)),
    ),
  }));
}

if (import.meta.main) {
  const days = 7;
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: GitHub Actions sets this, and no Turborepo task runs this file.
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    console.error("Usage: GITHUB_REPOSITORY=<owner>/<name> node scripts/unstable-tests.ts");
    process.exit(2);
  }
  const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  /** Each line of the answer is one JSON value. */
  const list = (path: string, pick: string) =>
    gh("api", "--paginate", `repos/${repository}/actions/${path}`, "--jq", pick).split("\n").filter(Boolean);
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19);
  const runs = list(
    `workflows/ci.yml/runs?event=workflow_dispatch&branch=main&per_page=100&created=%3E%3D${since}Z`,
    ".workflow_runs[]|{id,tree:.head_commit.tree_id,attempt:.run_attempt,conclusion,url:.html_url}|@json",
  ).map((line): Run => JSON.parse(line));
  const tests = unstable(runs, ({ id }) => {
    const kept = list(`runs/${id}/artifacts?per_page=100`, ".artifacts[]|select(.expired|not)|.name");
    if (!kept.some((name) => name.startsWith("tests-"))) return [];
    const folder = mkdtempSync(join(tmpdir(), "unstable-tests-"));
    try {
      gh("run", "download", `${id}`, "--repo", repository, "--pattern", "tests-*", "--dir", folder);
      return read(folder);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
  process.stdout.write(markdown(tests, days));
}
