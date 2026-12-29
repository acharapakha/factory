// The first proposal of an item is made while its commit is known on this machine only. The broker and the GitHub
// connector are the real ones; no unit may import both, so their test is here.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { pullRequestText } from "../packages/features/broker/src/activities/index.ts";
import { fixture } from "../packages/features/broker/tests/fakes.ts";
import { git, github } from "./github-http.ts";

const branch = "factory/item";
const CI = ".github/workflows/ci.yml";
const workflow = "on: push\njobs: { test: { runs-on: ubuntu-latest } }";
const STEPS = ["push", "pr", "merge"] as const;
type Files = Readonly<Record<string, string>>;

/** A repository with one commit on its base, and a second one that only the local copy has. */
function change(t: TestContext, base: Files) {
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
  const headRevision = commit("Hello, reader", {});
  const f = fixture();
  Object.assign(f.store.source, { baseRevision, headRevision, requiredChecks: [] });
  f.store.source.mirror = { path: mirror, headSha: headRevision };
  Object.assign(f.host, remote.host);
  t.after(() => remote.host.dispose());
  // The connector goes by the clock of the machine.
  Object.defineProperty(f.time, "value", { get: () => Date.now() });
  const send = async (step: (typeof STEPS)[number]) => {
    const { receiptState, recoveryRef } = await f.dispatch(f.request(step));
    if (receiptState !== "observed") return [receiptState, recoveryRef, f.store.grant?.state.tag];
    const proof = await f.probe(step);
    return ["variant" in proof && proof.variant];
  };
  return { ...f, ...remote, baseRevision, headRevision, send };
}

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

// A push and a merge need the approved base. An opening can follow a verified push after a move.
for (const [what, path, content] of [
  ["a file", "other.txt", "Another file"],
  ["the workflows", CI, workflow.replace("test", "another")],
] as const)
  for (const [sent, step] of STEPS.entries()) {
    const canOpen = step === "pr";
    const refused = canOpen ? "merge" : step;
    test(`changing ${what} on the target branch before ${step} stops ${refused}`, async (t) => {
      const f = change(t, { [CI]: workflow });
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

test("one look at a waiting merge reads the checks of the approved commit", async (t) => {
  const f = change(t, { [CI]: workflow });
  await f.ready();
  assert.deepEqual(await f.send("push"), ["present_matching"]);
  assert.deepEqual(await f.send("pr"), ["present_matching"]);
  f.checks.running = true;
  assert.equal((await f.send("merge"))[0], "proposed");
  const start = f.gets.length;
  assert.equal((await f.send("merge"))[0], "proposed");
  assert.equal(f.gets.length - start, 12);
  const commit = `/repos/org/repo/commits/${f.headRevision}`;
  assert.deepEqual(
    f.gets.slice(start).filter((path) => path.startsWith(commit)),
    ["check-suites", "check-runs", "status", "check-suites"].map((kind) => `${commit}/${kind}`),
  );
  assert.deepEqual(f.writes, ["push", "open"]);
  assert.ok(
    !f.gets.some((path) => /\/(collaborators|teams|installations|hooks|git\/(commits|trees|blobs))\b/.test(path)),
  );
  f.checks.running = false;
  assert.deepEqual(await f.send("merge"), ["present_matching"]);
});
