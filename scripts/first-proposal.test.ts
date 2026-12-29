// The first proposal of an item is made while its commit is known on this machine only. The broker and the GitHub
// connector are the real ones; no unit may import both, so their test is here.

import { expect, onTestFinished, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pullRequestText } from "../packages/features/broker/src/activities/index.ts";
import { fixture } from "../packages/features/broker/tests/fakes.ts";
import { git, github } from "./github-http.ts";

const branch = "factory/item";
const CI = ".github/workflows/ci.yml";
const workflow = "on: push\njobs: { test: { runs-on: ubuntu-latest } }";
const STEPS = ["push", "pr", "merge"] as const;
type Files = Readonly<Record<string, string>>;

/** A repository with one commit on its base, and a second one that only the local copy has. */
function change(base: Files) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "first-proposal-")));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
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
  onTestFinished(() => remote.host.dispose());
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
  test(`a commit message with ${what} is published ${sensitive ? "escaped" : "as it is"} and its pull request is found again`, async () => {
    const f = change({});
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
    expect(await f.send("push")).toStrictEqual(["present_matching"]);
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    const found = await f.probe("pr", "reconciling");
    if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
    const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
    const { operationId } = f.store.op;
    await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "pr", scope: f.proposal.scope });
    expect(await f.send("merge")).toStrictEqual(["present_matching"]);
    expect(f.writes).toStrictEqual(["push", "open", "merge"]);
    const [pull, ...others] = f.pulls;
    if (!(pull && others.length === 0)) expect.unreachable();
    if (!(pull.title.length <= 256 && pull.body.length <= 65_536)) expect.unreachable();
    expect(pull.title === text.title).toBe(!sensitive);
    expect(pull.body.startsWith(text.body.replace(/[ \t]+$/gm, ""))).toBe(!sensitive);
    if (sensitive) expect(pull.body).toMatch(/^\\# \\# Summary/);
    if (pull.body.match(/<!--/g)?.length !== 1) expect.unreachable();
    expect(pull.body).toMatch(
      /\n\nThis change was made by the factory\\?\.\n\n<!-- factory:open-pr:sha256:[0-9a-f]{64} -->$/,
    );
  });

// A target move after review must leave the branch free for the joined commit.
test("only the joined commit is pushed when the target moves after review", async () => {
  const f = change({});
  await f.ready();
  f.commitToBase("other.txt", "Another change");
  expect(await f.send("push")).toStrictEqual(["denied", "base_moved", "voided"]);
  expect(f.writes).toStrictEqual([]);
  expect(f.tip(branch)).toBe(undefined);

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
  expect(await f.send("push")).toStrictEqual(["present_matching"]);
  expect(f.tip(branch)).toBe(joined);
  expect(f.writes).toStrictEqual(["push"]);
});

test("an open pull request with a conflict never waits for checks", async () => {
  const f = change({});
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.checks.running = true;
  if ((await f.send("merge"))[0] !== "proposed") expect.unreachable();
  f.commitToBase("README.md", "Conflicting change");
  f.requests.length = 0;
  expect(await f.send("merge")).toStrictEqual(["denied", "base_moved", "voided"]);
  expect(f.requests).toStrictEqual(["POST /graphql"]);
  expect(f.writes).toStrictEqual(["push", "open"]);
});

// A direct merge still needs the approved base after the push.
for (const [what, path, content] of [
  ["a file", "other.txt", "Another file"],
  ["the workflows", CI, workflow.replace("test", "another")],
] as const)
  for (const [sent, step] of STEPS.entries()) {
    test(`changing ${what} on the target branch before ${step} stops the ${step === "push" ? "push" : "merge"}`, async () => {
      const f = change({ [CI]: workflow });
      await f.propose();
      f.store.approve();
      for (const step of STEPS.slice(0, sent)) expect(await f.send(step)).toStrictEqual(["present_matching"]);
      f.commitToBase(path, content);
      if (step === "push") {
        expect(await f.send(step)).toStrictEqual(["denied", "base_moved", "voided"]);
        expect(f.writes).toStrictEqual([]);
        return;
      }
      for (const next of STEPS.slice(sent, 2)) expect(await f.send(next)).toStrictEqual(["present_matching"]);
      expect(await f.send("merge")).toStrictEqual(["denied", "base_moved", "voided"]);
      expect(f.writes).toStrictEqual(["push", "open"]);
    });
  }

// Why: the host refuses a longer title only after the push. A text that fills the owner's card can't be approved at all.
test("no sign makes the escaped title or text too long for the host or for the card", async () => {
  const { host } = change({});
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
    if (!rendered.ok) expect.unreachable();
    if (!(rendered.value.title.length <= 256)) expect.unreachable(`title of ${sign}`);
    // The card shows the text in quotes. A third of its 65,536 characters leaves room for the commits and files.
    if (!(JSON.stringify(rendered.value.body).length <= 21_845)) expect.unreachable(`text of ${sign}`);
  }
});

test("one look at a waiting merge reads the checks of the approved commit", async () => {
  const f = change({ [CI]: workflow });
  await f.ready();
  expect(await f.send("push")).toStrictEqual(["present_matching"]);
  expect(await f.send("pr")).toStrictEqual(["present_matching"]);
  f.checks.running = true;
  if ((await f.send("merge"))[0] !== "proposed") expect.unreachable();
  const start = f.gets.length;
  if ((await f.send("merge"))[0] !== "proposed") expect.unreachable();
  if (f.gets.length - start !== 4) expect.unreachable();
  const commit = `/repos/org/repo/commits/${f.headRevision}`;
  expect(f.gets.slice(start).filter((path) => path.startsWith(commit))).toStrictEqual(
    ["check-suites", "check-runs", "status", "check-suites"].map((kind) => `${commit}/${kind}`),
  );
  expect(f.writes).toStrictEqual(["push", "open"]);
  if (f.gets.some((path) => /\/(collaborators|teams|installations|hooks|git\/(commits|trees|blobs))\b/.test(path)))
    expect.unreachable();
  f.checks.running = false;
  expect(await f.send("merge")).toStrictEqual(["present_matching"]);
});

test("all requests from push to verified merge", async () => {
  const f = change({ [CI]: workflow });
  await f.ready();
  f.requests.length = 0;
  // Measured on the previous implementation with the same login and one page per endpoint.
  const before = [11, 19, 37];
  const after = [];
  for (const step of STEPS) {
    const start = f.requests.length;
    expect(await f.send(step)).toStrictEqual(["present_matching"]);
    after.push(f.requests.length - start);
  }
  expect(after).toStrictEqual([3, 2, 11]);
  const commit = `GET /commits/${f.headRevision}`;
  expect(f.requests).toStrictEqual([
    "git ls-remote",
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
  console.info(
    `Requests from push through merge proof fell from ${before.reduce((n, count) => n + count)} to ${f.requests.length}`,
  );
});

test("branch requirements are read once for the approved head and once for the merged commit", async () => {
  const f = change({});
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.requests.length = 0;
  f.checks.required = "missing";
  if ((await f.send("merge"))[0] !== "proposed") expect.unreachable();
  expect(f.requests.filter((r) => r.includes("branches/main"))).toStrictEqual([
    "GET /rules/branches/main",
    "GET /branches/main",
  ]);
  expect(f.writes).toStrictEqual(["push", "open"]);
  f.checks.required = "test";
  expect(await f.send("merge")).toStrictEqual(["present_matching"]);

  const main = f.pulls[0]?.merged?.sha;
  if (!main) expect.unreachable();
  f.requests.length = 0;
  f.checks.required = "missing";
  const result = await f.host.getChecks(f.store.source.repo, main, [], "main");
  expect(result).toMatchObject({
    ok: true,
    value: { headSha: main, overall: "pending", awaited: "ci_check_missing:missing" },
  });
  expect(f.requests.filter((r) => r.includes("branches/main"))).toStrictEqual([
    "GET /rules/branches/main",
    "GET /branches/main",
  ]);
});

test("a lost merge reply is proved once without another merge", async () => {
  const f = change({});
  const { mergePr } = f.deps.host;
  f.deps.host.mergePr = async (input) => {
    await mergePr(input);
    throw new Error("The answer was lost");
  };
  await f.ready();
  await f.send("push");
  await f.send("pr");
  if ((await f.send("merge"))[0] !== "uncertain") expect.unreachable();
  f.requests.length = 0;
  const proof = await f.probe("merge", "reconciling");
  if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
  await f.api["effect.reconcile.v1"]({
    variant: "probe",
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 1,
    operationId: f.store.op.operationId,
    stepId: "merge",
    scope: f.proposal.scope,
  });
  if ((await f.dispatch(f.request("merge"))).receiptState !== "denied") expect.unreachable();
  expect(f.requests).toStrictEqual(["GET /pulls/1", `GET /git/commits/${f.pulls[0]?.merged?.sha}`]);
  expect(f.writes).toStrictEqual(["push", "open", "merge"]);
});
