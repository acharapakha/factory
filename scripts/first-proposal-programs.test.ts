// The first proposal of an item is made while its commit is known on this machine only. The broker and the GitHub
// connector are the real ones; no unit may import both, so their test is here.

import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Answer, type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import { pullRequestText } from "../packages/features/broker/src/activities/index.ts";
import { fixture } from "../packages/features/broker/tests/fakes.ts";
import { github } from "./github-http-programs.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const branch = "factory/item";
const CI = ".github/workflows/ci.yml";
const workflow = "on: push\njobs: { test: { runs-on: ubuntu-latest } }";
const STEPS = ["push", "pr", "merge"] as const;
type Files = Readonly<Record<string, string>>;

interface Commit {
  readonly parents: readonly string[];
  readonly files: Files;
}

function repository(mirrorObjects: string, remote: string) {
  const local = new Map<string, Commit>();
  const published = new Map<string, Commit>();
  const refs = new Map<string, string>();
  let next = 0;
  let mergeFiles: Files | undefined;

  const commit = (objects: Map<string, Commit>, parents: readonly string[], files: Files) => {
    const sha = (++next).toString(16).padStart(40, "0");
    objects.set(sha, { parents, files });
    return sha;
  };
  const ancestors = (objects: Map<string, Commit>, sha: string): Set<string> => {
    const object = objects.get(sha);
    if (!object) throw new Error(`Missing commit ${sha}`);
    return new Set([sha, ...object.parents.flatMap((parent) => [...ancestors(objects, parent)])]);
  };
  const common = (objects: Map<string, Commit>, left: string, right: string) => {
    const rightHistory = ancestors(objects, right);
    const base = [...ancestors(objects, left)].find((id) => rightHistory.has(id));
    if (!base) throw new Error("Missing common ancestor");
    return base;
  };
  const merge = (objects: Map<string, Commit>, left: string, right: string) => {
    const filesAt = (sha: string) => objects.get(sha)?.files ?? {};
    const base = filesAt(common(objects, left, right));
    const a = filesAt(left);
    const b = filesAt(right);
    const result = { ...a };
    for (const [path, content] of Object.entries(b)) {
      if (content === base[path]) continue;
      if (a[path] !== base[path] && a[path] !== content) return;
      result[path] = content;
    }
    return result;
  };
  const publish = (sha: string) => {
    for (const id of ancestors(local, sha)) {
      const object = local.get(id);
      if (object) published.set(id, object);
    }
  };
  const tip = (branch: string) => refs.get(branch.startsWith("refs/") ? branch : `refs/heads/${branch}`);
  const git = ({ args, cwd, env }: Call): Answer => {
    const flags = [...args];
    while (flags[0] === "-c") flags.splice(0, 2);
    const [command, ...parameters] = flags;
    const last = parameters.at(-1) ?? "";
    const objects = env.GIT_OBJECT_DIRECTORY === mirrorObjects ? local : published;
    const resolve = (ref: string) => tip(ref) ?? ref;
    switch (command) {
      case "init":
        return { stdout: `Initialized empty Git repository in ${cwd}/\n` };
      case "clone":
        if (last === remote && parameters.includes("--bare")) return {};
        break;
      case "rev-parse": {
        const sha = tip(last);
        return sha ? { stdout: `${sha}\n` } : { status: 1 };
      }
      case "cat-file":
        return objects.has(last)
          ? { stdout: "commit\n" }
          : { status: 128, stderr: "fatal: git cat-file: could not get object info\n" };
      case "show": {
        const object = objects.get(last);
        return object ? { stdout: `${object.parents.join(" ")}\n` } : { status: 128 };
      }
      case "rev-list": {
        const [from = "", to = ""] = last.split("..");
        const excluded = ancestors(objects, from);
        const ids = [...ancestors(objects, to)].filter((id) => !excluded.has(id));
        if (parameters.includes("--count")) return { stdout: `${ids.length}\n` };
        return {
          stdout: ids
            .reverse()
            .map((id) => `${id}\n`)
            .join(""),
        };
      }
      case "merge-base": {
        const left = parameters.at(-2) ?? "";
        if (parameters.includes("--is-ancestor")) return { status: ancestors(objects, last).has(left) ? 0 : 1 };
        return { stdout: `${common(objects, left, last)}\n` };
      }
      case "merge-tree": {
        mergeFiles = merge(objects, resolve(parameters.at(-2) ?? ""), resolve(last));
        return mergeFiles ? { stdout: `${"f".repeat(40)}\n` } : { status: 1 };
      }
      case "commit-tree": {
        const [, , left = "", , right = ""] = parameters;
        if (!mergeFiles) throw new Error("Missing merge tree");
        return { stdout: `${commit(objects, [left, right], mergeFiles)}\n` };
      }
      case "update-ref": {
        const [ref = "", sha = "", old] = parameters;
        if (refs.get(ref) !== old) return { status: 128 };
        refs.set(ref, sha);
        return {};
      }
      case "ls-remote": {
        const sha = tip(last);
        return sha ? { stdout: `${sha}\t${last}\n` } : { status: 2 };
      }
      case "push": {
        const [sha = "", ref = ""] = last.split(":");
        const old = refs.get(ref);
        const lease = parameters.find((arg) => arg.startsWith("--force-with-lease="));
        if (sha === old) return { stdout: `=\t${last}\t[up to date]\n` };
        if (lease !== `--force-with-lease=${ref}:${old ?? ""}`)
          return {
            status: 1,
            stdout: `!\t${last}\t[rejected] (stale info)\n`,
          };
        if (objects !== local || !objects.has(sha)) return { status: 1 };
        publish(sha);
        refs.set(ref, sha);
        const result = old ? ` \t${last}\t${old.slice(0, 7)}..${sha.slice(0, 7)}` : `*\t${last}\t[new branch]`;
        return { stdout: `To ${remote}\n${result}\nDone\n` };
      }
    }
    throw new Error(`Unexpected git call: ${args.join(" ")}`);
  };
  const seed = (base: Files) => {
    const files = { ...base, "README.md": "Hello" };
    const baseRevision = commit(local, [], files);
    publish(baseRevision);
    refs.set("refs/heads/main", baseRevision);
    const headRevision = commit(local, [baseRevision], { ...files, "README.md": "Hello, reader" });
    return { baseRevision, headRevision };
  };
  const commitToBase = (path: string, content: string) => {
    const base = tip("main") ?? "";
    const next = commit(published, [base], { ...published.get(base)?.files, [path]: content });
    refs.set("refs/heads/main", next);
  };
  const joinBase = (head: string) => {
    const base = tip("main") ?? "";
    for (const id of ancestors(published, base)) {
      const object = published.get(id);
      if (object) local.set(id, object);
    }
    const files = merge(local, head, base);
    if (!files) throw new Error("The changes conflict");
    return commit(local, [head, base], files);
  };
  return { git, seed, tip, commitToBase, joinBase };
}

/** A repository with one commit on its base, and a second one that only the local copy has. */
function change(base: Files) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "first-proposal-")));
  registerTestCleanup(() => rmSync(folder, { recursive: true, force: true }));
  const mirror = join(folder, "mirror");
  const objects = join(mirror, ".git/objects");
  mkdirSync(objects, { recursive: true });
  const state = repository(objects, join(folder, "remote.git"));
  standInFor({ git: state.git });
  const { baseRevision, headRevision } = state.seed(base);
  const remote = github(folder);
  const f = fixture();
  Object.assign(f.store.source, { baseRevision, headRevision, requiredChecks: [] });
  f.store.source.mirror = { path: mirror, headSha: headRevision };
  Object.assign(f.host, remote.host);
  registerTestCleanup(() => remote.host.dispose());
  // The connector goes by the clock of the machine.
  Object.defineProperty(f.time, "value", { get: () => Date.now() });
  const send = async (step: (typeof STEPS)[number]) => {
    const { receiptState, recoveryRef } = await f.dispatch(f.request(step));
    if (receiptState !== "observed") return [receiptState, recoveryRef, f.store.grant?.state.tag];
    const proof = await f.probe(step);
    return ["variant" in proof && proof.variant];
  };
  const { tip, commitToBase, joinBase } = state;
  return { ...f, ...remote, tip, commitToBase, joinBase, baseRevision, headRevision, mirror, send };
}

// Why: an agent writes the commit message. Whatever it holds, the connector has to take it, the host has to give the
// same text back, and after a lost answer the pull request has to be found by its hidden comment, not opened twice.
const imitation = `<!-- factory:open-pr:sha256:${"0".repeat(64)} -->`;
const HOSTILE = {
  "an imitation": `Add a limit \u202e${imitation}\r\n\r\n\`\`\`\n@team closes #12\u0000 \n\n${"z".repeat(70_000)}\n\n${imitation}`,
  "nothing but &": "&".repeat(70_000),
  "nothing but backticks": "`".repeat(70_000),
};

describe("first proposal programs", () => {
  for (const [sensitive, what] of [false, true].flatMap((each) =>
    (["an imitation", "nothing but &", "nothing but backticks"] as const).map((name) => [each, name] as const),
  ))
    it(`a commit message with ${what} is published ${sensitive ? "escaped" : "as it is"} and its pull request is found again`, async () => {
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
  it("only the joined commit is pushed when the target moves after review", async () => {
    const f = change({});
    await f.ready();
    f.commitToBase("other.txt", "Another change");
    expect(await f.send("push")).toStrictEqual(["denied", "base_moved", "approved"]);
    expect(f.writes).toStrictEqual([]);
    expect(f.tip(branch)).toBe(undefined);

    const joined = f.joinBase(f.headRevision);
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

  it("an open pull request with a conflict never waits for checks", async () => {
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
      it(`changing ${what} on the target branch before ${step} stops the ${step === "push" ? "push" : "merge"}`, async () => {
        const f = change({ [CI]: workflow });
        await f.propose();
        f.store.approve();
        for (const step of STEPS.slice(0, sent)) expect(await f.send(step)).toStrictEqual(["present_matching"]);
        f.commitToBase(path, content);
        if (step === "push") {
          expect(await f.send(step)).toStrictEqual(["denied", "base_moved", "approved"]);
          expect(f.writes).toStrictEqual([]);
          return;
        }
        for (const next of STEPS.slice(sent, 2)) expect(await f.send(next)).toStrictEqual(["present_matching"]);
        expect(await f.send("merge")).toStrictEqual(["denied", "base_moved", "voided"]);
        expect(f.writes).toStrictEqual(["push", "open"]);
      });
    }

  it("one look at a waiting merge reads the checks of the approved commit", async () => {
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

  it("all requests from push to verified merge", async () => {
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

  it("branch requirements are read once for the approved head and once for the merged commit", async () => {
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

  it("a lost merge reply is proved once without another merge", async () => {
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
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
