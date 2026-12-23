// The first proposal of an item is made while its commit is known on this machine only. The broker and the GitHub
// connector are the real ones; no unit may import both, so their test is here.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fixture } from "../packages/features/broker/tests/fakes.ts";
import { git, github } from "./github-http.ts";

const branch = "factory/item";
const workflow = (runsOn: string) => `
on: [push, pull_request]
jobs:
  test:
    strategy: { matrix: { os: [ubuntu-latest] } }
    runs-on: ${runsOn}
    steps: [{ run: "true" }]
`;

/** A repository with one commit on its base, and a second one that only the local copy has. */
function change(t: TestContext, runsOn: string | null) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "first-proposal-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const mirror = join(folder, "mirror");
  git(folder, "init", "--quiet", "--initial-branch=main", mirror);
  const commit = (text: string) => {
    writeFileSync(join(mirror, "README.md"), text);
    git(mirror, "add", "--all");
    git(mirror, "commit", "--quiet", "--message", text);
    return git(mirror, "rev-parse", "HEAD");
  };
  if (runsOn !== null) {
    mkdirSync(join(mirror, ".github/workflows"), { recursive: true });
    writeFileSync(join(mirror, ".github/workflows/ci.yml"), workflow(runsOn));
  }
  const baseRevision = commit("Hello");
  const remote = github(folder);
  const headRevision = commit("Hello, reader");
  const f = fixture();
  Object.assign(f.store.source, { baseRevision, headRevision, requiredChecks: [] });
  f.store.source.mirror = { path: mirror, headSha: headRevision };
  Object.assign(f.host, remote.host);
  t.after(() => remote.host.dispose());
  // The connector goes by the clock of the machine.
  Object.defineProperty(f.time, "value", { get: () => Date.now() });
  return { ...f, ...remote, baseRevision, headRevision };
}

// Why: a stand-in that knows more than GitHub hid that no first proposal could ever be made. The approval also has to
// outlive the facts that its own push makes known.
for (const [name, runsOn] of [
  ["no workflow", null],
  ["a workflow", "ubuntu-latest"],
  ["a workflow whose runner can't be named", `\${{ matrix.os }}`],
] as const)
  test(`with ${name}, a change nobody has pushed is proposed, approved and merged under one approval`, async (t) => {
    const f = change(t, runsOn);
    const { repo, baseBranch } = f.store.source;
    const pushedCommitTree = { commitSha: f.headRevision, mirrorPath: f.store.source.mirror?.path ?? "" };
    const target = { repo, branch, baseBranch, headSha: f.headRevision, pushedCommitTree };
    for (const effectClass of ["git_push", "open_pr", "merge"] as const) {
      const live = await f.host.liveFacts({ ...target, effectClass });
      // These answers were read from GitHub itself, for a commit that only the local copy had.
      assert.partialDeepStrictEqual(live, {
        ok: true,
        value: {
          triggers_executor: { status: "unknown", reason: "pushed_workflows_unverified" },
          integrations: { status: "unknown", reason: "missing_permission" },
          ref_state: { status: "known", state: "absent" },
          headIncludesBase: { status: "known", includesBase: true },
          checks_on_head: { status: "unknown", reason: "upstream_error" },
          branch_protection: { status: "unknown", reason: "missing_permission" },
          pr_state: { status: "not_applicable" },
        },
      });
    }
    await f.propose();
    f.store.approve();
    for (const step of ["push", "pr", "merge"]) {
      const { receiptState, recoveryRef } = await f.dispatch(f.request(step));
      assert.deepEqual([step, receiptState, recoveryRef], [step, "observed", undefined]);
      const proof = await f.probe(step);
      assert.equal("variant" in proof && proof.variant, "present_matching", step);
    }
    assert.deepEqual(f.writes, ["push", "open", "merge"]);
    assert.equal(git(f.store.source.mirror?.path ?? "", "rev-parse", "HEAD"), f.headRevision);
    assert.equal(f.tip(branch), f.headRevision);
    assert.notEqual(f.tip("main"), f.baseRevision);
    assert.equal(f.store.grant?.state.tag, "consumed");
  });
