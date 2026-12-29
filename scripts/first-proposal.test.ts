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
  return { ...f, ...remote, baseRevision, headRevision, mirror, send };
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

// A target move after review must leave the branch free for the joined commit.
test("only the joined commit is pushed when the target moves after review", async (t) => {
  const f = change(t, {});
  await f.ready();
  f.commitToBase("other.txt", "Another change");
  assert.deepEqual(await f.send("push"), ["denied", "base_moved", "voided"]);
  assert.deepEqual(f.writes, []);
  assert.equal(f.tip(branch), undefined);

  git(f.mirror, "fetch", "--quiet", f.remote, "main");
  git(f.mirror, "merge", "--quiet", "--no-edit", "FETCH_HEAD");
  const joined = git(f.mirror, "rev-parse", "HEAD");
  Object.assign(f.store.source, {
    baseRevision: f.tip("main"),
    headRevision: joined,
    mirror: { path: f.mirror, headSha: joined },
  });
  Object.assign(f.proposal, { operationKey: "joined", commandId: "joined" });
  await f.ready();
  assert.deepEqual(await f.send("push"), ["present_matching"]);
  assert.equal(f.tip(branch), joined);
  assert.deepEqual(f.writes, ["push"]);
});

test("an open pull request with a conflict never waits for checks", async (t) => {
  const f = change(t, {});
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.checks.running = true;
  assert.equal((await f.send("merge"))[0], "proposed");
  f.commitToBase("README.md", "Conflicting change");
  f.requests.length = 0;
  assert.deepEqual(await f.send("merge"), ["denied", "base_moved", "voided"]);
  assert.deepEqual(f.requests, ["POST /graphql"]);
  assert.deepEqual(f.writes, ["push", "open"]);
});

// A direct merge still needs the approved base after the push.
for (const [what, path, content] of [
  ["a file", "other.txt", "Another file"],
  ["the workflows", CI, workflow.replace("test", "another")],
] as const)
  for (const [sent, step] of STEPS.entries()) {
    test(`changing ${what} on the target branch before ${step} stops the ${step === "push" ? "push" : "merge"}`, async (t) => {
      const f = change(t, { [CI]: workflow });
      await f.propose();
      f.store.approve();
      for (const step of STEPS.slice(0, sent)) assert.deepEqual(await f.send(step), ["present_matching"]);
      f.commitToBase(path, content);
      if (step === "push") {
        assert.deepEqual(await f.send(step), ["denied", "base_moved", "voided"]);
        assert.deepEqual(f.writes, []);
        return;
      }
      for (const next of STEPS.slice(sent, 2)) assert.deepEqual(await f.send(next), ["present_matching"]);
      assert.deepEqual(await f.send("merge"), ["denied", "base_moved", "voided"]);
      assert.deepEqual(f.writes, ["push", "open"]);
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
  assert.equal(f.gets.length - start, 4);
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

test("all requests from push to verified merge", async (t) => {
  const f = change(t, { [CI]: workflow });
  await f.ready();
  f.requests.length = 0;
  // Measured on the previous implementation with the same login and one page per endpoint.
  const before = [11, 19, 37];
  const after = [];
  for (const step of STEPS) {
    const start = f.requests.length;
    assert.deepEqual(await f.send(step), ["present_matching"]);
    after.push(f.requests.length - start);
  }
  assert.deepEqual(after, [6, 2, 11]);
  const commit = `GET /commits/${f.headRevision}`;
  assert.deepEqual(f.requests, [
    "GET /repos/org/repo",
    "GET /repos/org/repo",
    "GET /git/ref/heads/main",
    "GET /git/ref/heads/factory/item",
    "git push",
    "git ls-remote",
    "POST /pulls",
    "GET /pulls/1",
    "POST /graphql",
    `${commit}/check-suites`,
    `${commit}/check-runs`,
    `${commit}/status`,
    "GET /repos/org/repo",
    "GET /rules/branches/main",
    "GET /branches/main",
    `${commit}/check-suites`,
    "PUT /pulls/1/merge",
    "GET /pulls/1",
    `GET /git/commits/${f.pulls[0]?.merged?.sha}`,
  ]);
  t.diagnostic(
    `Requests from push through merge proof fell from ${before.reduce((n, count) => n + count)} to ${f.requests.length}`,
  );
});

test("branch requirements are read once for the approved head and once for the merged commit", async (t) => {
  const f = change(t, {});
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.requests.length = 0;
  f.checks.required = "missing";
  assert.equal((await f.send("merge"))[0], "proposed");
  assert.deepEqual(
    f.requests.filter((r) => r.includes("branches/main")),
    ["GET /rules/branches/main", "GET /branches/main"],
  );
  assert.deepEqual(f.writes, ["push", "open"]);
  f.checks.required = "test";
  assert.deepEqual(await f.send("merge"), ["present_matching"]);

  const main = f.pulls[0]?.merged?.sha;
  assert.ok(main);
  f.requests.length = 0;
  f.checks.required = "missing";
  const result = await f.host.getChecks(f.store.source.repo, main, [], "main");
  assert.partialDeepStrictEqual(result, {
    ok: true,
    value: { headSha: main, overall: "pending", awaited: "ci_check_missing:missing" },
  });
  assert.deepEqual(
    f.requests.filter((r) => r.includes("branches/main")),
    ["GET /rules/branches/main", "GET /branches/main"],
  );
});

test("a lost merge reply is proved once without another merge", async (t) => {
  const f = change(t, {});
  const { mergePr } = f.deps.host;
  f.deps.host.mergePr = async (input) => {
    await mergePr(input);
    throw new Error("The answer was lost");
  };
  await f.ready();
  await f.send("push");
  await f.send("pr");
  assert.equal((await f.send("merge"))[0], "uncertain");
  f.requests.length = 0;
  const proof = await f.probe("merge", "reconciling");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  await f.api["effect.reconcile.v1"]({
    variant: "probe",
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 1,
    operationId: f.store.op.operationId,
    stepId: "merge",
    scope: f.proposal.scope,
  });
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied");
  assert.deepEqual(f.requests, ["GET /pulls/1", `GET /git/commits/${f.pulls[0]?.merged?.sha}`]);
  assert.deepEqual(f.writes, ["push", "open", "merge"]);
});
