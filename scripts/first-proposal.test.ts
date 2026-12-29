// The first proposal of an item is made while its commit is known on this machine only. The broker and the GitHub
// connector are the real ones; no unit may import both, so their test is here.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { pullRequestText } from "../packages/features/broker/src/activities/index.ts";
import { fixture } from "../packages/features/broker/tests/fakes.ts";
import { jobLines } from "../packages/features/human-desk/src/api/jobs.ts";
import { git, github } from "./github-http.ts";

const branch = "factory/item";
const CI = ".github/workflows/ci.yml";
const workflow = (runsOn: string, on = "[push, pull_request]", job = "test") => `
on: ${on}
jobs:
  ${job}:
    strategy: { matrix: { os: [ubuntu-latest] } }
    runs-on: ${runsOn}
    steps: [{ run: "true" }]
`;
const STEPS = ["push", "pr", "merge"] as const;
type Files = Readonly<Record<string, string>>;

/** A repository with one commit on its base, and a second one that only the local copy has. */
function change(t: TestContext, base: Files, changed: Files = {}, seen = false) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "first-proposal-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const mirror = join(folder, "mirror");
  git(folder, "init", "--quiet", "--initial-branch=main", mirror);
  mkdirSync(join(mirror, ".github/workflows"), { recursive: true });
  const commit = (text: string, files: Files) => {
    for (const [path, content] of Object.entries({ ...files, "README.md": text }))
      writeFileSync(join(mirror, path), content);
    git(mirror, "add", "--all");
    git(mirror, "commit", "--quiet", "--message", text);
    return git(mirror, "rev-parse", "HEAD");
  };
  const baseRevision = commit("Hello", base);
  const remote = github(folder);
  const headRevision = commit("Hello, reader", changed);
  const f = fixture();
  Object.assign(f.store.source, { baseRevision, headRevision, requiredChecks: [] });
  f.store.source.mirror = { path: mirror, headSha: headRevision };
  const { liveFacts } = remote.host;
  Object.assign(f.host, remote.host, {
    // An organization whose login may read who sees the repository. Only then can the jobs alone decide the reach.
    async liveFacts(target: Parameters<typeof liveFacts>[0]) {
      const read = await liveFacts(target);
      if (!seen || !read.ok) return read;
      const audience = { status: "known", members: [], teams: [], appInstallations: [] };
      const integrations = { status: "known", webhooks: [], appInstallations: [] };
      return { ok: true, value: { ...read.value, audience, integrations } };
    },
  });
  t.after(() => remote.host.dispose());
  // The connector goes by the clock of the machine.
  Object.defineProperty(f.time, "value", { get: () => Date.now() });
  const shown = () => jobLines(f.store.op.steps, JSON.stringify);
  const send = async (step: (typeof STEPS)[number]) => {
    const { receiptState, recoveryRef } = await f.dispatch(f.request(step));
    if (receiptState !== "observed") return [receiptState, recoveryRef, f.store.grant?.state.tag];
    const proof = await f.probe(step);
    return ["variant" in proof && proof.variant];
  };
  return { ...f, ...remote, folder, baseRevision, headRevision, shown, send };
}

// Why: a stand-in that knows more than GitHub hid that no first proposal could ever be made.
test("a commit that only the local copy has gives the facts that a proposal needs", async (t) => {
  const f = change(t, { [CI]: workflow("ubuntu-latest") });
  const { repo, baseBranch } = f.store.source;
  const pushedCommitTree = { commitSha: f.headRevision, mirrorPath: f.store.source.mirror?.path ?? "" };
  const target = { repo, branch, baseBranch, headSha: f.headRevision };
  for (const effectClass of ["git_push", "open_pr", "merge"] as const) {
    // These answers were read from GitHub itself.
    const facts = {
      integrations: { status: "unknown", reason: "missing_permission" },
      ref_state: { status: "known", state: "absent" },
      base_ref: { status: "known", state: "present", sha: f.baseRevision },
      checks_on_head: { status: "unknown", reason: "upstream_error" },
      branch_protection: { status: "unknown", reason: "missing_permission" },
      pr_state: { status: "not_applicable" },
    };
    const triggers_executor = { status: "unknown", reason: "pushed_workflows_unverified" };
    assert.partialDeepStrictEqual(await f.host.liveFacts({ ...target, effectClass }), {
      ok: true,
      value: { ...facts, triggers_executor },
    });
    assert.partialDeepStrictEqual(await f.host.liveFacts({ ...target, effectClass, pushedCommitTree }), {
      ok: true,
      value: { ...facts, triggers_executor: { status: "known" }, headIncludesBase: { status: "known" } },
    });
  }
});

const job = (events: string, name = "test") => `    "${CI}" job "${name}", runner "ubuntu-latest" (on ${events})`;
const unnamed = "unknown, because a job names its runner only when it runs.";
// Why: the owner decides on the jobs that the card names. The approval has to outlive the facts that its own push makes
// known, also where the jobs alone decide how far the change reaches.
for (const [name, base, changed, card] of [
  ["no workflow", {}, {}, ["  The push: none.", "  The pull request: none.", "  The merge: none."]],
  [
    "a workflow",
    { [CI]: workflow("ubuntu-latest") },
    {},
    ["  The push:", job("push"), "  The pull request:", job("pull_request"), "  The merge:", job("push")],
  ],
  [
    "a workflow that the change adds",
    {},
    { [CI]: workflow("ubuntu-latest") },
    ["  The push:", job("push"), "  The pull request:", job("pull_request"), "  The merge:", job("push")],
  ],
  [
    "a workflow that the change alters",
    { [CI]: workflow("ubuntu-latest", "pull_request") },
    { [CI]: workflow("ubuntu-latest", "[push, create]", "build") },
    [
      "  The push:",
      job("push, create", "build"),
      "  The pull request:",
      job("pull_request; from the workflow files the repository has now"),
      "  The merge:",
      job("push", "build"),
    ],
  ],
  [
    "a workflow whose runner can't be named",
    { [CI]: workflow(`\${{ matrix.os }}`) },
    {},
    [`  The push: ${unnamed}`, `  The pull request: ${unnamed}`, `  The merge: ${unnamed}`],
  ],
] as const)
  for (const seen of [false, true])
    test(`with ${name}, one approval covers the push, the opening and the merge${seen ? " when the audience is known" : ""}`, async (t) => {
      const f = change(t, base, changed, seen);
      await f.propose();
      assert.deepEqual(f.shown(), card);
      const free = seen && Object.keys({ ...base, ...changed }).length === 0;
      assert.equal(f.store.op.steps[1]?.destination.reach, free ? "project_inert" : "project_active");
      f.store.approve();
      for (const step of STEPS) assert.deepEqual([step, ...(await f.send(step))], [step, "present_matching"]);
      assert.deepEqual(f.writes, ["push", "open", "merge"]);
      assert.equal(f.tip(branch), f.headRevision);
      assert.notEqual(f.tip("main"), f.baseRevision);
      assert.equal(f.store.grant?.state.tag, "consumed");
    });

// Why: an agent writes the commit message. Whatever it holds, the connector has to take it, the host has to give the
// same text back, and after a lost answer the pull request has to be found by its hidden comment, not opened twice.
const imitation = `<!-- factory:open-pr:sha256:${"0".repeat(64)} -->`;
const HOSTILE = {
  "an imitation": `Add a limit \u202e${imitation}\r\n\r\n\`\`\`\n@team closes #12\u0000 \n\n${"z".repeat(70_000)}\n\n${imitation}`,
  "nothing but &": "&".repeat(70_000),
  "nothing but backticks": "`".repeat(70_000),
};
for (const [sensitive, what] of [false, true].flatMap((each) =>
  (["an imitation", "nothing but &", "nothing but backticks"] as const).map((name) => [each, name] as const),
))
  test(`a commit message with ${what} is published ${sensitive ? "escaped" : "as it is"} and its pull request is found again`, async (t) => {
    const f = change(t, {});
    const text = pullRequestText([{ id: f.headRevision, message: HOSTILE[what] }]);
    Object.assign(f.store.source, text);
    f.store.source.labels.sensitive = sensitive;
    const { host } = f.deps;
    const { openPr } = host;
    host.openPr = async (request) => {
      await openPr(request);
      throw new Error("The answer was lost");
    };
    await f.ready();
    assert.deepEqual(await f.send("push"), ["present_matching"]);
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
    const found = await f.probe("pr", "reconciling");
    assert.ok("variant" in found && found.variant === "present_matching");
    const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
    const { operationId } = f.store.op;
    await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "pr", scope: f.proposal.scope });
    assert.deepEqual(await f.send("merge"), ["present_matching"]);
    assert.deepEqual(f.writes, ["push", "open", "merge"]);
    const [pull, ...others] = f.pulls;
    assert.ok(pull && others.length === 0);
    assert.ok(pull.title.length <= 256 && pull.body.length <= 65_536);
    assert.equal(pull.title === text.title, !sensitive);
    assert.equal(pull.body.startsWith(text.body.replace(/[ \t]+$/gm, "")), !sensitive);
    if (sensitive) assert.match(pull.body, /^\\# \\# Summary/);
    assert.equal(pull.body.match(/<!--/g)?.length, 1);
    assert.match(
      pull.body,
      /\n\nThis change was made by the factory\\?\.\n\n<!-- factory:open-pr:sha256:[0-9a-f]{64} -->$/,
    );
  });

const reusable = {
  [CI]: `on: pull_request
jobs:
  test:
    uses: ./.github/workflows/test.yml
`,
  ".github/workflows/test.yml": workflow("ubuntu-latest", "workflow_call"),
};

// Why: an unknown list of jobs still belongs to the workflow files the owner approved.
test("after a verified push a new target job stops a pull request with unknown jobs", async (t) => {
  const f = change(t, reusable);
  await f.ready();
  assert.ok(f.shown().includes("  The pull request: unknown, because a job uses a workflow from another file."));
  assert.deepEqual(await f.send("push"), ["present_matching"]);
  f.commitToBase(".github/workflows/deploy.yml", workflow("[self-hosted, prod]", "pull_request_target", "deploy"));
  assert.deepEqual(await f.send("pr"), ["denied", "base_moved", "voided"]);
  assert.deepEqual(f.writes, ["push"]);
});

// Why: an unrelated change leaves the evidence for opening intact even if the jobs cannot be listed.
test("a pull request with unknown jobs opens after an unrelated target change", async (t) => {
  const f = change(t, reusable);
  await f.ready();
  assert.deepEqual(await f.send("push"), ["present_matching"]);
  f.commitToBase(".github/other.txt", "Another file");
  assert.deepEqual(await f.send("pr"), ["present_matching"]);
  assert.deepEqual(f.writes, ["push", "open"]);
  const jobs = f.store.op.steps[1]?.live?.triggers_executor;
  assert.equal(jobs?.status, "unknown");
  assert.ok(jobs?.workflowDigest);
});

// Why: the same job on the same runner can run different commands.
test("changing only the steps of an approved target job stops the pull request", async (t) => {
  const approved = workflow("ubuntu-latest", "pull_request_target");
  const f = change(t, { [CI]: approved });
  await f.ready();
  assert.ok(f.shown().includes(job("pull_request_target; from the workflow files the repository has now")));
  assert.deepEqual(await f.send("push"), ["present_matching"]);
  f.commitToBase(CI, approved.replace('"true"', '"false"'));
  assert.deepEqual(await f.send("pr"), ["denied", "base_moved", "voided"]);
  assert.deepEqual(f.writes, ["push"]);
});

// Why: a push and a merge need the approved base. Opening the pull request still needs the approved jobs.
for (const [what, path, content] of [
  ["a file", "other.txt", "Another file"],
  ["the workflows", CI, workflow("ubuntu-latest", "[push, pull_request]", "another")],
] as const)
  for (const [sent, step] of STEPS.entries()) {
    const canOpen = step === "pr" && path !== CI;
    const refused = canOpen ? "merge" : step;
    test(`changing ${what} on the target branch before ${step} stops ${refused}`, async (t) => {
      const f = change(t, { [CI]: workflow("ubuntu-latest") });
      await f.propose();
      f.store.approve();
      for (const step of STEPS.slice(0, sent)) assert.deepEqual(await f.send(step), ["present_matching"]);
      f.commitToBase(path, content);
      if (canOpen) assert.deepEqual(await f.send("pr"), ["present_matching"]);
      assert.deepEqual(await f.send(refused), ["denied", "base_moved", "voided"]);
      assert.deepEqual(f.writes, ["push", "open"].slice(0, canOpen ? 2 : sent));
    });
  }

// Why: the host refuses a longer title only after the push. A text that fills the owner's card can't be approved at all.
test("no sign makes the escaped title or text too long for the host or for the card", async (t) => {
  const { host } = change(t, {});
  const effect = { effectClass: "open_pr", targetRef: "pr", audience: "a", reach: "outside", shipping: false } as const;
  const facts = { triggersExecutor: "no", factsRevision: "f", checkedAt: "2026-01-01T00:00:00.000Z" } as const;
  const signs = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index));
  for (const sign of [...signs, "@a", "://", "www.a", "gh-1", "`a", "``\n", "\u{1f600}", "a\n"]) {
    const { title, body } = pullRequestText([{ id: "1", message: `a${sign.repeat(20_000)}` }]);
    const rendered = host.render({
      destination: { ...effect, ...facts },
      proposerLabels: { untrusted: true, sensitive: true },
      payload: { kind: "pr", head: branch, base: "main", title, body },
    });
    assert.ok(rendered.ok);
    assert.ok(rendered.value.title.length <= 256, `title of ${sign}`);
    // The card shows the text in quotes. A third of its 65,536 characters leaves room for the commits and files.
    assert.ok(JSON.stringify(rendered.value.body).length <= 21_845, `text of ${sign}`);
  }
});

// Why: two jobs that only look alike would hide from the owner whose file starts one, or on which machines it runs.
test("the card tells apart whose workflow starts a job and on which runner", () => {
  const known = (event: string, source: string, runner: object = { runsOn: ["prod"] }) => {
    return { source, workflowPath: CI, jobId: "test", event, ...runner };
  };
  const step = (action: string, ...triggeredJobs: object[]) => ({
    action,
    live: { triggers_executor: { status: "known", triggeredJobs } },
  });
  const unknown = { action: "git_push", live: { triggers_executor: { status: "unknown", reason: "too_many_jobs" } } };
  const merge = step("merge", known("push", "pushed", { runsOn: ["x64"], runnerGroup: "prod" }));
  const opening = step(
    "open_pr",
    known("pull_request", "pushed"),
    known("pull_request", "base"),
    known("pull_request_target", "base"),
  );
  assert.deepEqual(jobLines([unknown, opening, merge], JSON.stringify), [
    "  The push: unknown, because the workflow files name more jobs than can be listed.",
    "  The pull request:",
    `    "${CI}" job "test", runner "prod" (on pull_request)`,
    `    "${CI}" job "test", runner "prod" (on pull_request_target; from the workflow files the repository has now)`,
    "  The merge:",
    `    "${CI}" job "test", runner group "prod", "x64" (on push)`,
  ]);
});

// Why: the default branch can change independently of the approved target, even with no change of job names.
test("changing only a listener's runner expression voids the approval before the push", async (t) => {
  const path = ".github/workflows/deploy.yml";
  const listener = (key: string) => `name: Deploy\n${workflow(`\${{ inputs.${key} }}`, "workflow_run")}`;
  const f = change(t, { [CI]: workflow("linux"), [path]: listener("before") });
  git(f.folder, "--git-dir=remote.git", "branch", "release");
  f.store.source.baseBranch = "release";
  await f.ready();
  f.commitToBase(path, listener("after"));
  assert.deepEqual(await f.send("push"), ["denied", "approval_outdated", "voided"]);
  assert.deepEqual(f.writes, []);
});
