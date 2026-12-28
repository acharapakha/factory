import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type ChangeSummary, validateItemId, validateRunId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { compositionPath, removeEndedMirrors } from "../src/activities/host/index.ts";
import { askTools, execution, fixtureHost, hash, secondEmail } from "./host-fixture.ts";

export function git(cwd: string, ...args: string[]) {
  return execFileSync(
    "git",
    ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args],
    {
      cwd,
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      },
    },
  ).trim();
}

/** A run whose agent committed one change. */
function changed(t: TestContext, second = "second") {
  const f = fixtureHost(t);
  mkdirSync(f.workspace);
  git(f.workspace, "init", "--template=", "--initial-branch=work");
  function commit(body: string) {
    writeFileSync(join(f.workspace, "file"), body);
    git(f.workspace, "add", "file");
    git(f.workspace, "commit", "-qm", "change");
    return git(f.workspace, "rev-parse", "HEAD");
  }
  f.launch.workspace = { repository: "repo", baseRevision: commit("first") };
  f.state.head = commit(second);
  return f;
}

// Losing the clone must never lose a checked commit needed for shipping.
test("freezes the sandbox, checks the commit, and keeps only the mirror after teardown", async (t) => {
  const f = changed(t);
  let saved: { mirror: string; summary: ChangeSummary; diff: Uint8Array } | undefined;
  f.options.stage = async (_id, summary, diff, mirror) => {
    saved = { mirror, summary, diff };
    f.steps.push("stage");
  };
  const a = await f.open();
  await a.ready();
  const result = await a.run(execution);
  assert.match(f.specs[0]?.prompt ?? "", /Commit your work/);
  assert.match(f.specs[0]?.prompt ?? "", /subject.*two to six short sentences.*whole change/);
  assert.match(f.specs[0]?.prompt ?? "", /ticket's code, a link to it or any of its text/);
  assert.ok(f.state.head);
  assert.equal(result.wipCommit, f.state.head);
  await a.end();
  assert.ok(saved);
  assert.equal(saved.summary.headRevision, f.state.head);
  assert.equal(saved.summary.diffDigest, hash(Buffer.from(saved.diff).toString()));
  assert.equal(git(saved.mirror, "cat-file", "-t", f.state.head), "commit");
  assert.ok(!existsSync(f.workspace));
  assert.deepEqual(f.steps.slice(-7), [
    "stop",
    "stage",
    "remove-sandbox",
    "empty",
    "remove-empty",
    "network",
    "workspace",
  ]);
  assert.equal(f.sandboxes[1]?.workspace, "isolated_clone");
});

// Why: a change that was sent back is corrected, not begun anew. The approval must cover the whole of it, and an agent
// that changed nothing must not get the old change asked about again as if it were new.
// An agent may also throw its change away and build another. What is checked and shown is then that whole change.
for (const [corrects, does, files, continued = false] of [
  [false, "keeps its own change after a remark", ["file"], true],
  [true, "adds to it", ["file", "more"]],
  [true, "builds something else", ["more"]],
  [false, "adds nothing", []],
] as const)
  test(`a second attempt starts from the first one's commit and ${does}`, async (t) => {
    const first = changed(t);
    let mirror = "";
    first.options.stage = async (_id, _summary, _diff, path) => {
      mirror = path;
    };
    const a = await first.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    const { head: earlier } = first.state;
    assert.ok(earlier && first.launch.workspace);

    const f = fixtureHost(t);
    const journalId = `journal-${"0".repeat(64)}`;
    cpSync(mirror, join(f.root, `${journalId}.git`), { recursive: true });
    f.launch.writer = true;
    f.launch.workspace = {
      ...first.launch.workspace,
      [continued ? "continueFrom" : "start"]: { headRevision: earlier, journalId },
    };
    const given: unknown[] = [];
    const { prepare } = f.options.workspace;
    f.options.workspace.prepare = async (request) => {
      given.push(request.repository);
      assert.ok(request.repository);
      mkdirSync(f.workspace);
      git(f.workspace, "init", "--quiet", "--template=", "--initial-branch=work");
      git(f.workspace, "fetch", "--quiet", "--", request.repository.path, request.repository.baseRevision);
      git(f.workspace, "reset", "--quiet", "--hard", request.repository.baseRevision);
      if (corrects && files.length === 1) git(f.workspace, "reset", "--quiet", "--hard", `${earlier}~1`);
      if (corrects) {
        writeFileSync(join(f.workspace, "more"), "third");
        git(f.workspace, "add", "more");
        git(f.workspace, "commit", "-qm", "correct it");
      }
      f.state.head = git(f.workspace, "rev-parse", "HEAD");
      return prepare(request);
    };
    let summary: ChangeSummary | undefined;
    f.options.stage = async (_id, changes) => {
      summary = changes;
    };
    const b = await f.open();
    await b.ready();
    const result = await b.run(execution);
    assert.deepEqual(given, [{ path: join(f.root, `${journalId}.git`), baseRevision: earlier }]);
    if (corrects || continued) {
      assert.equal(result.wipCommit, f.state.head);
      assert.partialDeepStrictEqual(summary, {
        repository: "repo",
        baseRevision: first.launch.workspace.baseRevision,
        headRevision: f.state.head,
        commitCount: files.length,
      });
      assert.deepEqual(
        summary?.files.map(({ path }) => path),
        files,
      );
    } else {
      assert.equal(result.wipCommit, undefined);
      assert.equal(summary, undefined);
      assert.deepEqual(f.errors, ["no_commit"]);
    }
    await b.end();
  });

// Why: the agent wrote the address into its commit, so it has it. Another try could commit it in another form.
test("a commit with another account address ends the turn for good", async (t) => {
  const f = changed(t, secondEmail);
  const a = await f.open();
  await a.ready();
  await assert.rejects(a.run(execution), (error: { details?: { reason?: string }[] }) => {
    assert.equal(error.details?.[0]?.reason, "protected_value_shown");
    return true;
  });
  assert.ok(!f.steps.includes("stage"));
});

// Why: a push still reads the mirror of an item at work. Deleting that one loses the change, and deleting none fills the disk.
test("a mirror goes once its item has ended, and one that nothing names stays", async (t) => {
  const f = changed(t);
  const a = await f.open();
  await a.ready();
  await a.run(execution);
  await a.end();
  mkdirSync(join(f.root, "unknown.git"));
  const mirrors = () => readdirSync(f.root).filter((name) => name.endsWith(".git"));
  assert.equal(mirrors().length, 2);
  const { runId } = execution.fence;
  const asked: string[][] = [];
  const unknown = await removeEndedMirrors(f.root, async (runIds) => {
    asked.push([...runIds]);
    return [];
  });
  assert.deepEqual([asked, unknown, mirrors().length], [[[runId]], ["unknown"], 2]);
  await assert.rejects(removeEndedMirrors(f.root, () => Promise.reject(new Error("no_live_answer"))));
  assert.equal(mirrors().length, 2);
  await removeEndedMirrors(f.root, async () => [runId]);
  assert.deepEqual(mirrors(), ["unknown.git"]);
});

// A refused launch must also withdraw the network grant and preserve unrelated entries.
for (const fails of [false, true])
  test(`proxy entry is scoped to the run, start failure ${fails}`, async (t) => {
    const f = fixtureHost(t);
    const file = join(f.root, "settings.json");
    const other = { tokenSha256: "1".repeat(64), proxyAddress: "172.20.0.2", hosts: ["example.org"] };
    const initial = { version: 1, runs: [other] };
    writeFileSync(file, JSON.stringify(initial));
    const read = () => JSON.parse(readFileSync(file, "utf8"));
    f.options.proxy = { containerId: "proxy", settingsFile: file };
    f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    if (fails)
      f.options.containers.start = async () => {
        throw new Error(f.root);
      };
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    const env = f.sandboxes[0]?.env;
    assert.ok(env?.HTTPS_PROXY);
    const url = new URL(env.HTTPS_PROXY);
    assert.equal(url.host, "172.19.0.2:8080");
    assert.equal(env.HTTP_PROXY, url.href.slice(0, -1));
    assert.equal(env.NO_PROXY, "");
    if (!fails) {
      assert.equal(result.variant, "ready");
      assert.ok(hash(url.username) !== result.tokenHash);
      assert.deepEqual(read().runs[1], {
        tokenSha256: hash(url.username).slice(7),
        hosts: ["registry.npmjs.org"],
        proxyAddress: "172.19.0.2",
      });
      await a.end();
    } else assert.equal(result.variant, "provision_failed");
    assert.deepEqual(read(), initial);
    assert.ok(f.steps.includes("disconnect"));
  });

// Why: an agent that is told there is no network never installs the packages, so it can't run the repository's checks.
for (const [hosts, says] of [
  [[], /There is no network\.$/],
  [["registry.npmjs.org", "github.com"], /The network allows only HTTPS to registry\.npmjs\.org, github\.com\.$/],
] as const)
  test(`the agent is told what its network allows, with ${hosts.length} hosts`, async (t) => {
    const f = changed(t);
    const settingsFile = join(f.root, "settings.json");
    f.options.proxy = { containerId: "proxy", settingsFile };
    f.options.repository = async () => ({ path: f.workspace, hosts });
    let listed = "";
    let granted: unknown;
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      listed = await askTools(f, "tools/list");
      granted = existsSync(settingsFile)
        ? JSON.parse(readFileSync(settingsFile, "utf8")).runs.flatMap((run: { hosts: string[] }) => run.hosts)
        : [];
      yield { type: "turn.completed", stopReason: "end" };
    };
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    const { tools } = JSON.parse(listed).result;
    assert.match(tools.find(({ name }: { name: string }) => name === "run").description, says);
    assert.deepEqual(granted, hosts);
    await a.end();
  });

// A remote address cannot become a host Git invocation.
test("repository resolution accepts only a local path", async (t) => {
  const f = fixtureHost(t);
  f.options.repository = async () => ({ path: "https://example.org/repo", hosts: [] });
  f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
  const a = await f.open();
  const result = await a.calls["session.provision.v1"](f.receipt);
  assert.equal(result.variant === "provision_failed" && result.failingCheck, "local_repository_required");
  assert.deepEqual(f.steps, []);
});

// Nobody would ever ask for the mirror of a turn that was not sealed, and it can hold unchecked content.
for (const end of ["stopped", "killed"])
  test(`a worker ${end} during the check leaves no mirror`, async (t) => {
    const f = changed(t);
    const checking = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    f.options.stage = () => {
      checking.resolve();
      return held.promise;
    };
    const a = await f.open();
    await a.ready();
    const lost = assert.rejects(a.run(execution));
    await checking.promise;
    async function stop() {
      const ended = a.end();
      held.resolve();
      await Promise.all([lost, ended]);
    }
    if (end === "stopped") await stop();
    else await f.open();
    assert.deepEqual(
      readdirSync(f.root, { recursive: true }).filter((name) => String(name).endsWith(".git") && name !== "work/.git"),
      [],
    );
    if (end === "killed") await stop();
  });

// A record that could not be written names no mirror, so nobody would ever remove it.
test("a failed seal takes the mirror with it", async (t) => {
  const f = changed(t);
  const { rename } = fs;
  let staged = false;
  f.options.stage = async () => {
    staged = true;
  };
  t.mock.method(fs, "rename", async (...args: Parameters<typeof rename>) => {
    if (staged && String(args[1]).endsWith(".json")) {
      staged = false;
      throw new Error("disk");
    }
    return rename(...args);
  });
  const a = await f.open();
  await a.ready();
  await assert.rejects(a.run(execution), { type: "turn_lost" });
  const found = await a.read();
  assert.ok(found.variant === "found" && found.phase === "lost");
  assert.deepEqual(
    readdirSync(f.root).filter((name) => name.endsWith(".git")),
    [],
  );
});

const parentRunId = "writer-run";
assert.ok(validateRunId(parentRunId));

/** Prepares a sealed commit P on top of base B so delegated runs can start from P. */
async function prepareParentHead(t: TestContext) {
  const f = fixtureHost(t);
  mkdirSync(f.workspace);
  git(f.workspace, "init", "--template=", "--initial-branch=work");
  mkdirSync(join(f.workspace, "inside"), { recursive: true });
  mkdirSync(join(f.workspace, "outside"), { recursive: true });
  writeFileSync(join(f.workspace, "inside", "a.txt"), "base-in");
  writeFileSync(join(f.workspace, "outside", "writer.txt"), "base-out");
  git(f.workspace, "add", ".");
  git(f.workspace, "commit", "-qm", "base");
  const baseRevision = git(f.workspace, "rev-parse", "HEAD");
  writeFileSync(join(f.workspace, "outside", "writer.txt"), "writer-change");
  git(f.workspace, "add", ".");
  git(f.workspace, "commit", "-qm", "writer part");
  const parentHead = git(f.workspace, "rev-parse", "HEAD");
  f.launch.writer = true;
  f.launch.workspace = { repository: "repo", baseRevision };
  f.state.head = parentHead;
  let mirror = "";
  f.options.stage = async (_id, _summary, _diff, path) => {
    mirror = path;
  };
  const a = await f.open();
  await a.ready();
  await a.run(execution);
  await a.end();
  return { baseRevision, parentHead, mirror };
}

function delegatedHost(
  t: TestContext,
  { baseRevision, parentHead, mirror }: Awaited<ReturnType<typeof prepareParentHead>>,
  delegation: NonNullable<ReturnType<typeof fixtureHost>["launch"]["delegation"]>,
  mutate: (workspace: string) => void,
) {
  const f = fixtureHost(t);
  const journalId = `journal-${"0".repeat(64)}`;
  cpSync(mirror, join(f.root, `${journalId}.git`), { recursive: true });
  f.launch.writer = true;
  f.launch.delegation = delegation;
  f.launch.workspace = {
    repository: "repo",
    baseRevision,
    continueFrom: { headRevision: parentHead, journalId },
  };
  const { prepare } = f.options.workspace;
  f.options.workspace.prepare = async (request) => {
    assert.ok(request.repository);
    mkdirSync(f.workspace);
    git(f.workspace, "init", "--quiet", "--template=", "--initial-branch=work");
    git(f.workspace, "fetch", "--quiet", "--", request.repository.path, request.repository.baseRevision);
    git(f.workspace, "reset", "--quiet", "--hard", request.repository.baseRevision);
    mutate(f.workspace);
    f.state.head = git(f.workspace, "rev-parse", "HEAD");
    return prepare(request);
  };
  return f;
}

// Why: a writer that splits work into parts may not have made a commit yet before handing off to helpers.
test("a writer may end with a staged delegation request and no commit", async (t) => {
  const f = fixtureHost(t);
  mkdirSync(f.workspace);
  git(f.workspace, "init", "--template=", "--initial-branch=work");
  writeFileSync(join(f.workspace, "file"), "base");
  git(f.workspace, "add", "file");
  git(f.workspace, "commit", "-qm", "base");
  const baseRevision = git(f.workspace, "rev-parse", "HEAD");
  f.launch.writer = true;
  f.launch.workspace = { repository: "repo", baseRevision };
  f.state.head = baseRevision;
  const staged = [{ logicalTurn: execution.logicalTurn, publicationSlot: 1 }];
  f.options.facts = async () => ({ stagedRequests: staged, failureObservations: [] });
  const a = await f.open();
  await a.ready();
  const result = await a.run(execution);
  await a.end();
  assert.equal(result.variant, "completed");
  assert.equal(result.wipCommit, undefined);
  assert.deepEqual(result.stagedRequests, staged);
  assert.deepEqual(f.errors, []);
  assert.deepEqual(
    readdirSync(f.root).filter((name) => name.endsWith(".git")),
    [],
  );
});

// Why: a helper starts from the last accepted head with base B, checks only its own commits against its paths,
// keeps a scanned report, and may finish report-only with no commit.
test("a helper commits inside its paths with a report, or finishes report-only without a commit", async (t) => {
  const parent = await prepareParentHead(t);
  const delegation = {
    variant: "helper" as const,
    parentRunId,
    partIndex: 0,
    allowedPaths: ["inside/**"],
  };

  const committed = delegatedHost(t, parent, delegation, (ws) => {
    writeFileSync(join(ws, "inside", "part.txt"), "helper-work");
    git(ws, "add", ".");
    git(ws, "commit", "-qm", "helper part");
  });
  committed.state.reply = "Implemented inside/part.txt";
  let summary: ChangeSummary | undefined;
  committed.options.stage = async (_id, s) => {
    summary = s;
  };
  const h1 = await committed.open();
  await h1.ready();
  const r1 = await h1.run(execution);
  await h1.end();
  assert.equal(r1.variant, "completed");
  assert.equal(r1.wipCommit, committed.state.head);
  assert.equal(summary?.baseRevision, parent.baseRevision);
  assert.deepEqual(summary?.files.map(({ path }) => path).sort(), ["inside/part.txt", "outside/writer.txt"]);
  assert.deepEqual(committed.kept, ["Implemented inside/part.txt"]);
  assert.deepEqual(committed.released, []);
  const journal1 = JSON.parse(readFileSync(join(committed.root, `${r1.journalRef}.json`), "utf8")) as {
    reportDigest?: string;
    summaryDigest?: string;
  };
  assert.equal(journal1.reportDigest, hash("Implemented inside/part.txt"));
  assert.ok(journal1.summaryDigest);

  const reportOnly = delegatedHost(t, parent, delegation, () => {});
  reportOnly.state.reply = "Checked files, no edits needed";
  const h2 = await reportOnly.open();
  await h2.ready();
  const r2 = await h2.run(execution);
  await h2.end();
  assert.equal(r2.variant, "completed");
  assert.equal(r2.wipCommit, undefined);
  assert.deepEqual(reportOnly.errors, []);
  assert.deepEqual(reportOnly.kept, ["Checked files, no edits needed"]);
  assert.deepEqual(reportOnly.released, []);
  const journal2 = JSON.parse(readFileSync(join(reportOnly.root, `${r2.journalRef}.json`), "utf8")) as {
    reportDigest?: string;
    summaryDigest?: string;
  };
  assert.equal(journal2.reportDigest, hash("Checked files, no edits needed"));
  assert.equal(journal2.summaryDigest, undefined);
});

// Why: only commits since the helper's start head inside its declared paths may be kept; deletions, renames,
// symlink targets, intermediate edits and rewritten history are all refused with out_of_scope.
for (const [label, mutate] of [
  [
    "edit outside paths",
    (ws: string) => {
      writeFileSync(join(ws, "outside", "extra.txt"), "nope");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "out");
    },
  ],
  [
    "deletion outside paths",
    (ws: string) => {
      rmSync(join(ws, "outside", "writer.txt"));
      git(ws, "add", "-A");
      git(ws, "commit", "-qm", "delete out");
    },
  ],
  [
    "rename outside paths",
    (ws: string) => {
      git(ws, "mv", "inside/a.txt", "outside/moved.txt");
      git(ws, "commit", "-qm", "rename out");
    },
  ],
  [
    "symlink target outside paths",
    (ws: string) => {
      symlinkSync("../outside/writer.txt", join(ws, "inside", "escape"));
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "link out");
    },
  ],
  [
    "intermediate edit outside paths later reverted",
    (ws: string) => {
      writeFileSync(join(ws, "outside", "temp.txt"), "temp");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "temp out");
      rmSync(join(ws, "outside", "temp.txt"));
      writeFileSync(join(ws, "inside", "ok.txt"), "ok");
      git(ws, "add", "-A");
      git(ws, "commit", "-qm", "clean up");
    },
  ],
  [
    "rewritten start head",
    (ws: string) => {
      writeFileSync(join(ws, "inside", "ok.txt"), "ok");
      git(ws, "add", ".");
      git(ws, "commit", "--amend", "-qm", "rewritten");
    },
  ],
  [
    "reset to base revision",
    (ws: string) => {
      git(ws, "reset", "--hard", "HEAD~1");
    },
  ],
] as const) {
  test(`helper seal refuses ${label} with out_of_scope and keeps nothing`, async (t) => {
    const parent = await prepareParentHead(t);
    const f = delegatedHost(
      t,
      parent,
      { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
      mutate,
    );
    const a = await f.open();
    await a.ready();
    await assert.rejects(a.run(execution), (error: { details?: { reason?: string }[] }) => {
      assert.equal(error.details?.[0]?.reason, "out_of_scope");
      return true;
    });
    assert.ok(!f.steps.includes("stage"));
    assert.deepEqual(f.kept, []);
    await a.end();
  });
}

// Why: an exposed protected value stops the whole ticket even when a helper also wrote out of scope.
test("protected value scan runs before helper scope refusal", async (t) => {
  const parent = await prepareParentHead(t);
  const f = delegatedHost(
    t,
    parent,
    { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
    (ws) => {
      writeFileSync(join(ws, "outside", "leak.txt"), secondEmail);
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "leak");
    },
  );
  const a = await f.open();
  await a.ready();
  await assert.rejects(a.run(execution), (error: { details?: { reason?: string }[] }) => {
    assert.equal(error.details?.[0]?.reason, "protected_value_shown");
    return true;
  });
  await a.end();
});

// Why: the closing writer may adopt the last accepted helper head unchanged as the stage's single final change.
test("a closing run adopts an unchanged in-pass head with its own mirror and summary", async (t) => {
  const parent = await prepareParentHead(t);
  const f = delegatedHost(t, parent, { variant: "closing", parentRunId }, () => {});
  let saved: { summary: ChangeSummary; mirror: string } | undefined;
  f.options.stage = async (_id, summary, _diff, mirror) => {
    saved = { summary, mirror };
  };
  const a = await f.open();
  await a.ready();
  const result = await a.run(execution);
  await a.end();
  assert.equal(result.variant, "completed");
  assert.equal(result.wipCommit, parent.parentHead);
  assert.equal(saved?.summary.baseRevision, parent.baseRevision);
  assert.equal(saved?.summary.headRevision, parent.parentHead);
  assert.ok(saved && existsSync(saved.mirror));
});

// Why: the closing writer may adopt the last accepted helper head unchanged as the stage's single final change.
test("a resumed closing writer reads its own journal before the original composition", async (t) => {
  const parent = await prepareParentHead(t);
  const f = delegatedHost(t, parent, { variant: "closing", parentRunId }, () => {});
  assert.ok(f.launch.workspace);
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  f.launch.workspace.composed = { itemId, key: hash("absent"), headRevision: "b".repeat(40) };
  const a = await f.open();
  await a.ready();
  const result = await a.run(execution);
  await a.end();
  assert.equal(result.wipCommit, parent.parentHead);
});

for (const again of [false, true])
  test(`a closing run ${again ? "delegates again on" : "adopts"} a composed head with its own mirror and summary`, async (t) => {
    const parent = await prepareParentHead(t);
    const f = delegatedHost(t, parent, { variant: "closing", parentRunId }, () => {});
    const key = hash("inputs");
    const itemId = "item";
    assert.ok(validateItemId(itemId));
    const path = compositionPath(f.root, itemId, key);
    cpSync(parent.mirror, path, { recursive: true });
    f.launch.workspace = {
      repository: "repo",
      baseRevision: parent.baseRevision,
      composed: { headRevision: parent.parentHead, itemId, key },
    };
    const prepare = f.options.workspace.prepare;
    f.options.workspace.prepare = async (request) => {
      assert.deepEqual(request.repository, { path, baseRevision: parent.parentHead });
      return prepare(request);
    };
    let saved: { summary: ChangeSummary; mirror: string } | undefined;
    f.options.stage = async (_id, summary, _diff, mirror) => {
      saved = { summary, mirror };
    };
    const staged = [{ logicalTurn: execution.logicalTurn, publicationSlot: 1 }];
    if (again) f.options.facts = async () => ({ stagedRequests: staged, failureObservations: [] });
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    await a.end();
    assert.equal(result.variant, "completed");
    if (again) assert.deepEqual(result.stagedRequests, staged);
    assert.equal(result.wipCommit, parent.parentHead);
    assert.equal(saved?.summary.baseRevision, parent.baseRevision);
    assert.equal(saved?.summary.headRevision, parent.parentHead);
    assert.ok(saved && existsSync(saved.mirror));
    assert.equal(saved.mirror, join(f.root, `${result.journalRef}.git`));
    assert.equal(git(saved.mirror, "cat-file", "-t", parent.parentHead), "commit");
  });

// Why: an existing symlink in the commit tree must not let a helper link escape scope, and symlink cycles must fail.
test("helper symlink traversal through an existing tree link or cycle is refused while a plain link passes", async (t) => {
  const parent = await prepareParentHead(t);
  // Seed an existing base symlink inside/alias -> ../outside in the parent head.
  const baseWithLink = delegatedHost(t, parent, { variant: "closing", parentRunId }, (ws) => {
    symlinkSync("../outside", join(ws, "inside", "alias"));
    git(ws, "add", ".");
    git(ws, "commit", "-qm", "base alias");
  });
  let aliasMirror = "";
  baseWithLink.options.stage = async (_id, _s, _d, path) => {
    aliasMirror = path;
  };
  const setupHost = await baseWithLink.open();
  await setupHost.ready();
  const setupRes = await setupHost.run(execution);
  await setupHost.end();
  assert.equal(setupRes.variant, "completed");
  assert.ok(setupRes.wipCommit);
  const aliasedParent = { baseRevision: parent.baseRevision, parentHead: setupRes.wipCommit, mirror: aliasMirror };

  for (const [label, mutate] of [
    [
      "target traversing existing base symlink",
      (ws: string) => {
        symlinkSync("alias/writer.txt", join(ws, "inside", "new"));
        git(ws, "add", ".");
        git(ws, "commit", "-qm", "through alias");
      },
    ],
    [
      "target landing on existing base symlink",
      (ws: string) => {
        symlinkSync("alias", join(ws, "inside", "new"));
        git(ws, "add", ".");
        git(ws, "commit", "-qm", "to alias");
      },
    ],
    [
      "mutual symlink circle",
      (ws: string) => {
        symlinkSync("b", join(ws, "inside", "a"));
        symlinkSync("a", join(ws, "inside", "b"));
        git(ws, "add", ".");
        git(ws, "commit", "-qm", "circle");
      },
    ],
    [
      "self symlink circle",
      (ws: string) => {
        symlinkSync("loop", join(ws, "inside", "loop"));
        git(ws, "add", ".");
        git(ws, "commit", "-qm", "self circle");
      },
    ],
    [
      "directory ancestor circle",
      (ws: string) => {
        symlinkSync(".", join(ws, "inside", "loop"));
        git(ws, "add", ".");
        git(ws, "commit", "-qm", "dir circle");
      },
    ],
  ] as const) {
    const f = delegatedHost(
      t,
      aliasedParent,
      { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
      mutate,
    );
    const a = await f.open();
    await a.ready();
    await assert.rejects(
      a.run(execution),
      (error: { details?: { reason?: string }[] }) => error.details?.[0]?.reason === "out_of_scope",
      label,
    );
    assert.deepEqual(f.kept, []);
    await a.end();
  }

  // Plain link to a regular file inside allowedPaths is still accepted.
  const okHost = delegatedHost(
    t,
    aliasedParent,
    { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
    (ws) => {
      symlinkSync("a.txt", join(ws, "inside", "ok-link"));
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "plain link");
    },
  );
  okHost.state.reply = "Added link";
  const a = await okHost.open();
  await a.ready();
  const res = await a.run(execution);
  await a.end();
  assert.equal(res.variant, "completed");
  assert.equal(res.wipCommit, okHost.state.head);
});

// Why: helper transcripts must never be stored before checks pass, and a pattern secret in the report must be
// reported as a secret even when the commit is also out of scope.
test("helper pattern-only secret in report is withheld before path scope check and stores no transcript", async (t) => {
  const parent = await prepareParentHead(t);
  const f = delegatedHost(
    t,
    parent,
    { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
    (ws) => {
      writeFileSync(join(ws, "outside", "extra.txt"), "out of scope");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "out");
    },
  );
  f.state.reply = "Found secret PATTERN_SECRET_VALUE";
  const baseOutput = f.options.output;
  f.options.output = (receipt) => ({
    ...baseOutput(receipt),
    scanner: {
      scan: async (bytes) =>
        ok(
          Buffer.from(bytes).includes("PATTERN_SECRET_VALUE")
            ? [{ kind: "rule", rule: "fixture", startLine: 1, endLine: 1, startColumn: 1, endColumn: 20 }]
            : [],
        ),
    },
  });
  const a = await f.open();
  await a.ready();
  await assert.rejects(a.run(execution), (error: { details?: { reason?: string }[] }) => {
    assert.equal(error.details?.[0]?.reason, "report_withheld");
    return true;
  });
  assert.deepEqual(f.released, []);
  assert.deepEqual(f.kept, []);
  assert.ok(!f.steps.includes("stage"));
  await a.end();
});

// Why: after a late remark forces a restart, an unchanged final turn must preserve and re-seal the helper's earlier commit.
test("helper restart after late remark keeps and re-seals its earlier commit when the last turn adds nothing", async (t) => {
  const parent = await prepareParentHead(t);
  const turn1 = delegatedHost(
    t,
    parent,
    { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"], startHead: parent.parentHead },
    (ws) => {
      writeFileSync(join(ws, "inside", "part.txt"), "helper-work");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "helper commit");
    },
  );
  let turn1Mirror = "";
  turn1.options.stage = async (_id, _s, _d, path) => {
    turn1Mirror = path;
  };
  const h1 = await turn1.open();
  await h1.ready();
  const r1 = await h1.run(execution);
  await h1.end();
  assert.equal(r1.variant, "completed");
  assert.ok(r1.wipCommit);

  // Turn 2 restarts from the helper's own commit (continueFrom) while startHead remains the original delegated head.
  const turn2 = delegatedHost(
    t,
    { baseRevision: parent.baseRevision, parentHead: r1.wipCommit, mirror: turn1Mirror },
    { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"], startHead: parent.parentHead },
    () => {},
  );
  turn2.state.reply = "Reviewed remark, earlier commit is complete";
  let resealed: { summary: ChangeSummary; mirror: string } | undefined;
  turn2.options.stage = async (_id, summary, _d, mirror) => {
    resealed = { summary, mirror };
  };
  const h2 = await turn2.open();
  await h2.ready();
  const r2 = await h2.run(execution);
  await h2.end();
  assert.equal(r2.variant, "completed");
  assert.equal(r2.wipCommit, r1.wipCommit);
  assert.equal(resealed?.summary.headRevision, r1.wipCommit);
  assert.equal(resealed?.summary.baseRevision, parent.baseRevision);
  assert.ok(resealed && existsSync(resealed.mirror));
  const j2 = JSON.parse(readFileSync(join(turn2.root, `${r2.journalRef}.json`), "utf8")) as {
    summaryDigest?: string;
    reportDigest?: string;
  };
  assert.ok(j2.summaryDigest);
  assert.equal(j2.reportDigest, hash("Reviewed remark, earlier commit is complete"));
});

// Why: a report-only helper must provide non-blank text, while a helper that commits may leave report text empty.
test("report-only helper refuses blank text while a committed helper allows empty text", async (t) => {
  const parent = await prepareParentHead(t);
  const delegation = { variant: "helper" as const, parentRunId, partIndex: 0, allowedPaths: ["inside/**"] };

  for (const blank of ["", "   \n\t  "]) {
    const empty = delegatedHost(t, parent, delegation, () => {});
    empty.state.reply = blank;
    const h = await empty.open();
    await h.ready();
    await assert.rejects(h.run(execution), (error: { details?: { reason?: string }[] }) => {
      assert.equal(error.details?.[0]?.reason, "invalid_report");
      return true;
    });
    assert.deepEqual(empty.kept, []);
    await h.end();
  }

  const committed = delegatedHost(t, parent, delegation, (ws) => {
    writeFileSync(join(ws, "inside", "part.txt"), "work");
    git(ws, "add", ".");
    git(ws, "commit", "-qm", "work");
  });
  committed.state.reply = "";
  const h = await committed.open();
  await h.ready();
  const res = await h.run(execution);
  await h.end();
  assert.equal(res.variant, "completed");
  assert.equal(res.wipCommit, committed.state.head);
  assert.deepEqual(committed.kept, [""]);
  const j = JSON.parse(readFileSync(join(committed.root, `${res.journalRef}.json`), "utf8")) as {
    reportDigest?: string;
  };
  assert.equal(j.reportDigest, hash(""));
});

const combinedLaunch = (t: TestContext) => {
  const f = fixtureHost(t);
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  f.launch.writer = true;
  f.launch.delegation = { variant: "closing", parentRunId };
  f.launch.workspace = {
    repository: "repo",
    baseRevision: "a".repeat(40),
    composed: { itemId, key: hash("missing"), headRevision: "b".repeat(40) },
  };
  return f;
};

test("an ordinary writer cannot use a combined copy", async (t) => {
  const f = combinedLaunch(t);
  delete f.launch.delegation;
  const a = await f.open();
  const result = await a.calls["session.provision.v1"](f.receipt);
  assert.equal(result.variant === "provision_failed" && result.failingCheck, "launch_content_mismatch");
  assert.equal(f.sandboxes.length, 0);
});

test("an unreadable combined copy allows provisioning to be repeated", async (t) => {
  const f = combinedLaunch(t);
  const a = await f.open();
  const copy = f.launch.workspace?.composed;
  assert.ok(copy);
  const path = compositionPath(f.root, copy.itemId, copy.key);
  mkdirSync(path, { recursive: true });
  const stat = fs.lstat;
  t.mock.method(fs, "lstat", async (...args: Parameters<typeof stat>) => {
    if (args[0] === path) throw Object.assign(new Error("disk"), { code: "EIO" });
    return stat(...args);
  });
  await assert.rejects(a.calls["session.provision.v1"](f.receipt), /composition_unavailable/);
  assert.equal(f.sandboxes.length, 0);
  t.mock.restoreAll();
  await a.ready();
  await a.end();
});

test("a missing combined copy refuses provisioning before a workspace is made", async (t) => {
  const f = combinedLaunch(t);
  const a = await f.open();
  const result = await a.calls["session.provision.v1"](f.receipt);
  assert.equal(result.variant === "provision_failed" && result.failingCheck, "composition_missing");
  assert.equal(f.sandboxes.length, 0);
});
