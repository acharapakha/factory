import { execFileSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { affected } from "./ci-jobs.ts";
import { ensureLabel, github, type Job, jobs, lastFullRun, request, runs } from "./ci-runs.ts";

type Merge = { number?: number; sha?: string; files: string[]; ran: string[] };
type Result = Job & { tests: string[] };
const red = (job: Job) =>
  ["failure", "cancelled", "timed_out", "action_required", "startup_failure"].includes(job.conclusion ?? "");

export function failedTests(log: string) {
  const found = new Set<string>();
  for (const line of stripVTControlCharacters(log).split(/\r?\n/)) {
    const name = line.replace(/^\d{4}-\d\d-\d\dT\S+\s+/, "").match(/^\s*(?:not ok \d+ - |✖ )(.+)/)?.[1];
    if (name && name !== "failing tests:") found.add(name.replace(/ \([\d.]+ms\)$/, ""));
  }
  return [...found];
}

// Only generated numbers and links are Markdown. Keep data on a single line.
const text = (value: string) =>
  value
    .replaceAll("@", "＠")
    .replaceAll("#", "＃")
    .replace(/[\p{C}\p{Z}]/gu, " ")
    .replace(/[^\p{L}\p{N} ]/gu, (c) => `&#${c.codePointAt(0)};`);
export function report(
  url: string,
  results: Result[],
  merges: Merge[] | undefined,
  open: boolean,
  complete = true,
  selectAffected = affected,
) {
  const failed = results.filter(red);
  const link = `[Full run](${url})`;
  if (!failed.length) {
    const green =
      complete &&
      results.some((j) => j.name === "ci-ok" && j.conclusion === "success") &&
      results.every((j) => j.conclusion === "success" || j.conclusion === "skipped");
    return { action: green && open ? "close" : "none", body: `${link} passed.` };
  }

  const changes = (merges ?? []).map((merge) => ({ ...merge, reaches: selectAffected(merge.files) }));
  const lines = [`${link} failed.`];
  for (const job of failed) {
    if (job.name === "ci-ok" && failed.length > 1) continue;
    const suspects = changes
      .filter((m) => m.reaches(job.name))
      .sort((a, b) => Number(a.ran.includes(job.name)) - Number(b.ran.includes(job.name)));
    const refs = suspects.map((m) => (m.number ? `#${m.number}` : m.sha?.slice(0, 12)));
    lines.push("", `### [${text(job.name)}](${url}/job/${job.id})`, ...job.tests.map((name) => `- ${text(name)}`));
    if (!job.tests.length) lines.push("No failed test names found.");
    if (!merges) lines.push("No merge history available since a green run. Chance or the outside world is possible.");
    else if (!refs.length) lines.push("No matching merges. Chance or the outside world could explain this.");
    else if (refs.length === 1 && !suspects[0]?.ran.includes(job.name)) lines.push(`Most likely: ${refs[0]}`);
    else
      lines.push(
        "Possible merges, untested first",
        ...suspects.map((m, i) => `- ${refs[i]}${m.ran.includes(job.name) ? "" : " (no run found)"}`),
      );
  }
  return { action: open ? "comment" : "open", body: lines.join("\n") };
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1e8 });
const objectId = (id: string) => /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(id);
async function sinceGreen(get = github) {
  const green = await lastFullRun(get, "green");
  if (!green) return;
  if (!objectId(green.head_sha)) throw new Error("Missing green commit");
  const history = git("log", "--first-parent", "--merges", "--format=%H %P %s", `${green.head_sha}..HEAD`);
  const changes: Merge[] = [];
  for (const line of history.split("\n")) {
    if (!line) continue;
    const [sha, before, head] = line.split(" ");
    if (!sha || !before || !head || ![sha, before, head].every(objectId)) throw new Error("Missing merge parents");
    const files = git("diff", "--name-only", "--no-renames", "-z", before, sha).split("\0").filter(Boolean);
    let number = Number(line.match(/ Merge pull request #(\d+)\b/)?.[1]);
    const ran: string[] = [];
    for (const run of await runs(get, head)) {
      if (run.event !== "pull_request" || run.repository.id !== run.head_repository?.id) continue;
      const checked = await jobs(get, run.id);
      const target = checked.find((job) => job.name.startsWith("prepare (main #"));
      const id = Number(target?.name.match(/^prepare \(main #(\d+)\)$/)?.[1]);
      if (!id || (number && id !== number)) continue;
      number = id;
      ran.push(...checked.filter((job) => job.conclusion === "success" || red(job)).map((job) => job.name));
    }
    changes.push({ sha, number, files, ran });
  }
  return changes;
}

const label = "full-run";
async function openIssue(get = github) {
  for (let page = 1; ; page++) {
    const issues = await get<{ number: number; pull_request?: unknown }[]>(
      `issues?state=open&labels=${label}&per_page=100&page=${page}`,
    );
    const issue = issues.find((issue) => !issue.pull_request);
    if (issue || issues.length < 100) return issue?.number;
  }
}

export async function fullRun(env: NodeJS.ProcessEnv, api = { github, request, ensureLabel }) {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, NEEDS = "" } = env;
  const url = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  const needs: Record<string, { result: string }> = JSON.parse(NEEDS);
  const complete = Object.entries(needs).every(
    ([name, { result }]) => result === (name === "release" ? "skipped" : "success"),
  );
  const results: Result[] = [];
  for (const job of await jobs(api.github, Number(GITHUB_RUN_ID))) {
    if (job.name === "full-run") continue;
    let tests: string[] = [];
    if (red(job)) {
      try {
        tests = failedTests(await (await api.request(`actions/jobs/${job.id}/logs`)).text());
      } catch {
        tests = ["Log unavailable. See the failed job."];
      }
    }
    results.push({ ...job, tests });
  }
  let issue = await openIssue(api.github);
  // A broken graph or missing history should not hide a failure.
  let summary: ReturnType<typeof report>;
  try {
    const merges = results.some(red) ? await sinceGreen(api.github) : [];
    summary = report(url, results, merges, !!issue, complete);
  } catch {
    summary = report(url, results, undefined, !!issue, complete);
  }
  const { action, body } = summary;
  if (action === "none") return;
  if (action === "close" && (await lastFullRun(api.github, "any"))?.id !== Number(GITHUB_RUN_ID)) return;
  // A long list of failures can exceed GitHub's limit on one comment.
  const parts = body.match(/[\s\S]{1,60000}(?:\n|$)|[\s\S]{1,60000}/g) ?? [];
  if (action === "open") {
    await api.ensureLabel(label);
    const opened = await api.request("issues", "POST", {
      title: "Full run failed",
      body: parts.shift(),
      labels: [label],
    });
    issue = (await opened.json()).number;
  }
  for (const part of parts) await api.request(`issues/${issue}/comments`, "POST", { body: part });
  if (action === "close") await api.request(`issues/${issue}`, "PATCH", { state: "closed" });
}
if (process.argv[1] === import.meta.filename) await fullRun(process.env);
