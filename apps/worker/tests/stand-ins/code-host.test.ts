// The stand-in code host over real Git: what the broker and the gate read from it, and what a second process finds.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { CodeHostResult, RenderedBody } from "@acharapakha/factory-ports/code-host";
import { type DiskCodeHost, diskCodeHost, seedRepository } from "./code-host.ts";

const repo = { owner: "example", name: "demo", defaultBranch: "main" };
const branch = "work/ex-1";
let texts: Pick<RenderedBody, "head" | "base" | "title" | "body">;
let expectedRepresentationDigest: RenderedBody["digest"];
let folder: string;
let base: string;
let head: string;
let mirrorPath: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
const value = <T>(result: CodeHostResult<T>): T => {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
};
/** Another process on the same folder: it shares nothing with the first but the disk. */
const open = () => diskCodeHost({ folder, repo, pendingReads: 2 });
const facts = async (host: DiskCodeHost) =>
  value(
    await host.liveFacts({
      repo,
      branch,
      baseBranch: "main",
      headSha: head,
      effectClass: "merge",
      pushedCommitTree: { commitSha: head, mirrorPath },
    }),
  );
const push = (host: DiskCodeHost) => host.pushBranch({ repo, branch, headSha: head, expectedOldSha: null, mirrorPath });
const openPr = (host: DiskCodeHost) =>
  host.openPr({ repo, operationId: "op-1", expectedHeadSha: head, ...texts, expectedRepresentationDigest });
const merge = (host: DiskCodeHost, expectedBaseSha = base) =>
  host.mergePr({
    repo,
    prNumber: 1,
    expectedHeadSha: head,
    expectedBaseRef: "main",
    expectedBaseSha,
    mergeMethod: "merge",
    requiredChecksOnHead: ["test"],
    expectedPrRepresentationDigest: expectedRepresentationDigest,
  });

beforeEach(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "code-host-")));
  base = await seedRepository({ folder, repo }, { "README.md": "Hello\n" }, "sha256");
  mirrorPath = join(folder, "mirror");
  git(folder, "clone", "--quiet", join(folder, "repository.git"), mirrorPath);
  writeFileSync(join(mirrorPath, "README.md"), "Hello, reader\n");
  git(mirrorPath, "commit", "--quiet", "--all", "--message", "Greet");
  head = git(mirrorPath, "rev-parse", "HEAD");
  const { digest, title, body } = value(
    await open().render({
      destination: {
        effectClass: "open_pr",
        targetRef: "pr",
        audience: "private",
        reach: "project_inert",
        shipping: false,
        triggersExecutor: "no",
        factsRevision: "1",
        checkedAt: "2026-01-01T00:00:00.000Z",
      },
      proposerLabels: { untrusted: false, sensitive: false },
      payload: { kind: "pr", head: branch, base: "main", title: "Greet the reader", body: "Closes EX-1." },
    }),
  );
  texts = { head: branch, base: "main", title, body };
  expectedRepresentationDigest = digest;
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

// Why: the whole path is only proved if the ticket's change really reaches the base, and only after its checks.
test("a change is pushed, waits for its checks and is merged, once", async () => {
  const before = await facts(open());
  assert.equal(before.ref_state.status === "known" && before.ref_state.state, "absent");
  // What GitHub told about a commit nobody had pushed. A stand-in that knew more hid that no proposal was possible.
  const unknown = (reason: string) => ({ status: "unknown", reason });
  assert.deepEqual(before.checks_on_head, unknown("unverified_404"));
  assert.deepEqual(before.triggers_executor, unknown("pushed_workflows_unverified"));
  assert.deepEqual(before.integrations, unknown("missing_permission"));
  assert.deepEqual(before.branch_protection, unknown("missing_permission"));
  assert.deepEqual(before.pr_state, { status: "not_applicable" });
  assert.equal(before.headIncludesBase.status === "known" && before.headIncludesBase.includesBase, true);

  value(await push(open()));
  value(await openPr(open()));
  assert.equal((await merge(open())).ok, false);
  const seen: string[] = [];
  for (let reading = 0; reading < 2; reading += 1) {
    const { checks_on_head: checks } = await facts(open());
    seen.push(checks.status === "known" ? checks.checks.overall : checks.status);
  }
  assert.deepEqual(seen, ["pending", "green"]);
  const more = await open().liveFacts({ repo, branch, headSha: head, effectClass: "merge", requiredChecks: ["other"] });
  const { checks_on_head: checks } = value(more);
  assert.equal(checks.status === "known" && checks.checks.awaited, "ci_check_missing:other");

  const receipt = value(await merge(open()));
  const remote = join(folder, "repository.git");
  assert.equal(git(remote, "rev-parse", "main"), receipt.mergeCommitSha);
  assert.equal(value(await open().getChecks(repo, receipt.mergeCommitSha, "main")).overall, "green");
  assert.equal(git(remote, "rev-parse", "main^1"), base);
  assert.equal(git(remote, "show", "main:README.md"), "Hello, reader");
  assert.equal((await merge(open())).ok, false);
  assert.deepEqual(
    open()
      .writes()
      .map((entry) => entry.split(" ")[0]),
    ["push", "open", "merge"],
  );
});

// Why: after a crash the factory asks what happened, so every probe has to find what an earlier process did.
test("the probes of a later process find each step, and nothing before it", async () => {
  const ref = () => open().probeRef({ repo, branch, expectedSha: head });
  const pull = () =>
    open().probePr({
      repo,
      operationId: "op-1",
      head: branch,
      base: "main",
      expectedHeadSha: head,
      expectedRepresentationDigest,
    });
  const merged = () =>
    open().probeMerge({
      repo,
      prNumber: 1,
      expectedHeadSha: head,
      expectedBaseRef: "main",
      expectedBaseSha: base,
      expectedPrRepresentationDigest: expectedRepresentationDigest,
    });
  const variants = async () => {
    const answers = await Promise.all([ref(), pull(), merged()]);
    return answers.map((answer) => (answer.ok ? answer.result.variant : "failed"));
  };
  assert.deepEqual(await variants(), ["absent", "absent", "absent"]);
  value(await push(open()));
  value(await openPr(open()));
  assert.deepEqual(await variants(), ["present_matching", "present_matching", "absent"]);
  for (let reading = 0; reading < 2; reading += 1) await facts(open());
  value(await merge(open()));
  assert.deepEqual(await variants(), ["present_matching", "present_matching", "present_matching"]);
});

// Why: a base that moved is the case an approval doesn't cover, so the stand-in must refuse it like the real host.
test("a merge onto a moved base and a push over another commit are refused", async () => {
  value(await push(open()));
  value(await openPr(open()));
  for (let reading = 0; reading < 2; reading += 1) await facts(open());
  const moved = await merge(open(), head);
  assert.equal(moved.ok ? "merged" : moved.error.kind, "precondition_failed");
  git(mirrorPath, "commit", "--quiet", "--amend", "--message", "Another");
  const other = git(mirrorPath, "rev-parse", "HEAD");
  const second = { repo, branch, headSha: other, expectedOldSha: null, mirrorPath };
  assert.equal((await open().pushBranch(second)).ok, false);
  assert.equal(git(join(folder, "repository.git"), "rev-parse", "main"), base);
});

// Why: a corrected change goes to the same pull request, so its words must change there and only from the known ones.
test("a pushed correction updates its open pull request from the words that were there", async () => {
  value(await push(open()));
  value(await openPr(open()));
  const old = head;
  git(mirrorPath, "commit", "--quiet", "--allow-empty", "--message", "Greet better");
  head = git(mirrorPath, "rev-parse", "HEAD");
  value(await open().pushBranch({ repo, branch, headSha: head, expectedOldSha: old, mirrorPath }));
  const title = "Greet the reader better";
  const digestNow = digest({ head: branch, base: "main", title, body: texts.body });
  const update = (expectedPreviousRepresentationDigest: typeof digestNow) =>
    open().updatePr({
      repo,
      prNumber: 1,
      expectedHeadSha: head,
      ...texts,
      title,
      expectedPreviousRepresentationDigest,
      expectedRepresentationDigest: digestNow,
    });
  assert.equal((await update(digestNow)).ok, false);
  assert.equal(value(await update(expectedRepresentationDigest)).representationDigest, digestNow);
  const probe = await open().probePr({
    repo,
    prNumber: 1,
    head: branch,
    base: "main",
    expectedHeadSha: head,
    expectedRepresentationDigest: digestNow,
  });
  assert.equal(probe.ok && probe.result.variant, "present_matching");
  assert.equal(open().writes().at(-1), "update example/demo#1");
});
