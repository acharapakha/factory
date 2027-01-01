import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { type ChangeSummary, type TurnHandoffs, validateRunId } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { removeEndedMirrors } from "../src/activities/host/index.ts";
import { git, workspaceCommand } from "./git.ts";
import { askTools, closeHostFixtures, execution, fixtureHost, hash, secondEmail, turn } from "./host-fixture.ts";

/** A run whose agent committed one change. */
function changed(second = "second", filename = "file") {
  const f = fixtureHost();
  mkdirSync(join(f.workspace, dirname(filename)), { recursive: true });
  git(f.workspace, "init", "--template=", "--initial-branch=work");
  function commit(body: string) {
    writeFileSync(join(f.workspace, filename), body);
    git(f.workspace, "add", filename);
    git(f.workspace, "commit", "-qm", "change");
    return git(f.workspace, "rev-parse", "HEAD");
  }
  f.launch.workspace = { repository: "repo", baseRevision: commit("first") };
  f.state.head = commit(second);
  return f;
}

const parentRunId = "writer-run";
if (!validateRunId(parentRunId)) expect.unreachable();

/** Prepares a sealed commit P on top of base B so delegated runs can start from P. */
async function prepareParentHead() {
  const f = fixtureHost();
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
  { baseRevision, parentHead, mirror }: Awaited<ReturnType<typeof prepareParentHead>>,
  delegation: NonNullable<ReturnType<typeof fixtureHost>["launch"]["delegation"]>,
  mutate: (workspace: string) => void,
) {
  const f = fixtureHost();
  const journalId = `journal-${"0".repeat(64)}`;
  cpSync(mirror, join(f.root, `${journalId}.git`), { recursive: true });
  f.launch.writer = true;
  f.launch.delegation = delegation;
  f.launch.workspace = {
    repository: "repo",
    baseRevision,
    continueFrom: { headRevision: parentHead, journalId },
  };
  const workspace = join(f.root, "runs", execution.fence.runId, "workspace");
  const { prepare } = f.options.workspace;
  f.options.workspace.prepare = async (request) => {
    if (!request.repository) expect.unreachable();
    const result = await prepare(request);
    if (!result.ok) return result;
    mkdirSync(workspace, { recursive: true });
    git(workspace, "init", "--quiet", "--template=", "--initial-branch=work");
    git(workspace, "fetch", "--quiet", "--", request.repository.path, request.repository.baseRevision);
    git(workspace, "reset", "--quiet", "--hard", request.repository.baseRevision);
    mutate(workspace);
    f.state.head = git(workspace, "rev-parse", "HEAD");
    return ok({ ...result.value, workspace });
  };
  f.options.workspace.remove = async () => {
    rmSync(dirname(workspace), { recursive: true, force: true });
    return ok(undefined);
  };
  return { ...f, workspace };
}

describe("host workspace", () => {
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      mock.restore();
    }
  });

  it.each(["settled", "no reason", "no answer", "dirty"])(
    "keeps a returned commit only when supported (%s)",
    async (outcome) => {
      const f = changed();
      const workspace = f.launch.workspace;
      const headRevision = f.state.head;
      if (!workspace || !headRevision) expect.unreachable();
      const journalId = `journal-${"1".repeat(64)}`;
      git(f.workspace, "clone", "--quiet", "--bare", f.workspace, join(f.root, `${journalId}.git`));
      f.launch.workspace = { ...workspace, start: { headRevision, journalId } };
      f.launch.writer = true;
      const exec = f.options.containers.exec;
      f.options.containers.exec = async (id, scope, command) => {
        const result = await exec(id, scope, command);
        const { argv } = command;
        if (!result.ok || !argv.includes("status")) return result;
        const status = workspaceCommand(f.workspace, "git", argv.slice(1)).stdout;
        return ok({
          ...result.value,
          stdout: (async function* () {
            yield status;
          })(),
        });
      };
      const objective = "The owner chose to defer the export feature.";
      const content = {
        objective,
        messages: [],
        ...(outcome !== "no answer" && { reviewReturnWithOwnerInput: true as const }),
      };
      f.options.readTurn = async (input) => ({ execution: input, content });
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        if (outcome === "dirty") writeFileSync(join(f.workspace, "file"), "uncommitted edit");
        if (outcome !== "no reason")
          await askTools(f, "tools/call", {
            name: "handoff",
            arguments: {
              typeOfWork: "implementation",
              result: "done",
              smooth: "yes",
              decisions: [{ what: "Keep the commit unchanged", why: "The owner deferred the missing export feature." }],
            },
          });
        yield { type: "turn.completed", stopReason: "end" };
      };
      const host = await f.open();
      await host.ready();
      const result = await host.run({ ...execution, turnContentDigest: digest(content) });
      await host.end();
      if (result.variant !== "completed") expect.unreachable();
      expect(result.wipCommit).toBe(outcome === "settled" ? headRevision : undefined);
      expect(existsSync(join(f.root, `${result.journalRef}.git`))).toBe(outcome === "settled");
      expect(f.inputs).toHaveLength(1);
    },
  );

  it.each([
    "blocked twice",
    "silent retry",
    "different wording",
    "recovered",
    "waiting",
    "spend limit",
    "unrelated blocker",
  ])("handles a writer ending without a commit when %s", async (outcome) => {
    const f = changed();
    const base = f.launch.workspace?.baseRevision;
    if (!base) expect.unreachable();
    git(f.workspace, "reset", "--hard", base);
    f.state.head = base;
    f.launch.writer = true;
    const notices: string[] = [];
    f.options.logToolInventory = (line) => {
      notices.push(line);
      if (outcome === "recovered") throw new Error("log sink unavailable");
    };
    if (outcome === "spend limit") f.options.allowance = async () => "spend_limit";
    const firstWords =
      outcome === "unrelated blocker"
        ? "The upstream API returned permission denied."
        : outcome === "recovered"
          ? "This session is read-only, so I could not make the requested change."
          : outcome === "spend limit"
            ? "I can't edit or commit files in this run."
            : "I could not edit because it is read-only.";
    const secondWords =
      outcome === "different wording"
        ? "The command was still refused."
        : "I still can't edit or commit files in this run.";
    f.state.turn = async function* () {
      const second = f.inputs.length === 2;
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      if (second && outcome === "recovered") {
        writeFileSync(join(f.workspace, "file"), "fixed");
        git(f.workspace, "commit", "-qam", "Fix the file");
        f.state.head = git(f.workspace, "rev-parse", "HEAD");
      } else {
        if (!second && outcome !== "recovered" && outcome !== "spend limit")
          await askTools(f, "tools/call", {
            name: "handoff",
            arguments: { typeOfWork: "implementation", result: "blocked", smooth: "no", heldUp: firstWords },
          });
        if (second && outcome === "different wording")
          await askTools(f, "tools/call", {
            name: "handoff",
            arguments: { typeOfWork: "implementation", result: "blocked", smooth: "no" },
          });
        if (!second || outcome !== "silent retry")
          yield { type: "assistant.text", text: second ? secondWords : firstWords };
      }
      yield { type: "turn.completed", stopReason: second && outcome === "waiting" ? "waiting" : "end" };
    };
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    const retries = outcome !== "spend limit" && outcome !== "unrelated blocker";
    expect(f.inputs).toHaveLength(retries ? 2 : 1);
    expect(f.specs[0]?.prompt).toContain("read-only on purpose");
    expect(f.specs[0]?.prompt).toContain("mcp__sandbox__edit_file");
    expect(f.specs[0]?.prompt).toContain("mcp__sandbox__write_file");
    expect(f.specs[0]?.prompt).toContain("mcp__sandbox__run");
    const inventories = notices.filter((line) => line.includes("tool inventory"));
    expect(inventories).toHaveLength(f.specs.length);
    expect(inventories[0]).toContain(execution.fence.runId);
    expect(inventories[0]).toContain(JSON.stringify(f.specs[0]?.tools));
    if (retries) {
      expect(f.steps).toContain("resume");
      expect(f.inputs[1]?.objective.text).toContain("Use the workspace tools first");
      expect(f.inputs[1]?.objective.text).toContain("read-only on purpose");
      expect(f.inputs[1]?.objective.text).toContain("mcp__sandbox__run");
    }
    if (result.variant !== "completed") expect.unreachable();
    const { handoffs }: { handoffs: TurnHandoffs } = JSON.parse(
      readFileSync(join(f.root, `${result.journalRef}.json`), "utf8"),
    );
    expect(handoffs.handoff?.heldUp).toBe(
      outcome === "blocked twice" || outcome === "different wording"
        ? secondWords
        : outcome === "recovered" || outcome === "waiting"
          ? undefined
          : firstWords,
    );
    expect(result.wipCommit).toBe(outcome === "recovered" ? f.state.head : undefined);
    expect(result.turnOutcome).toBe(outcome === "waiting" ? "waiting_for" : "result");
    expect(f.errors.includes("workspace_tools_still_blocked")).toBe(outcome === "blocked twice");
    expect(f.advice.join(" ")).not.toContain(secondWords);
    await a.end();
  });

  it("reminds a writer about the workspace tools when its conversation resumes", async () => {
    const f = changed();
    f.launch.writer = true;
    const a = await f.open();
    await a.ready();
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield { type: "turn.completed", stopReason: f.inputs.length === 1 ? "waiting" : "end" };
    };
    await a.run(execution);
    await a.run({ ...execution, logicalTurn: turn(2), batchId: "batch-2" });
    expect(f.steps).toContain("resume");
    expect(f.inputs[1]?.objective.text).toContain("read-only on purpose");
    expect(f.inputs[1]?.objective.text).toContain("mcp__sandbox__edit_file");
    expect(f.inputs[1]?.objective.text).toContain("mcp__sandbox__run");
    await a.end();
  });

  it.each([3, 4, 6])("asks a separate designer before the writer at %i completed rounds", async (count) => {
    const f = fixtureHost();
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
    f.state.head = f.launch.workspace.baseRevision;
    const ends = [
      { reason: "change_checks_failed" },
      { reason: "sent_back", headRevision: "b".repeat(40) },
      { reason: "join_refused" },
    ];
    f.launch.roundHistory = { count, ends };
    const calls: string[] = [];
    const parts = [{ title: "Handle missing configuration", text: "Report the missing path during setup." }];
    f.options.split = async (question) => {
      expect(f.inputs).toHaveLength(0);
      expect(question).toEqual({ execution, round: 6, parts });
      return [true];
    };
    f.options.ask = async ({ rules, text }) => {
      if (!rules.includes("why the work keeps returning")) return '{"extra":false}';
      expect(f.inputs).toHaveLength(0);
      calls.push(text);
      const advice = "The adapter assumes the old target. Use the existing target adapter.";
      return count === 6 ? JSON.stringify({ advice, parts }) : advice;
    };
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    if (count === 4) {
      expect(calls).toHaveLength(0);
      expect(f.inputs[0]?.objective.text).toBe("private objective");
    } else {
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0] ?? "null")).toMatchObject({
        objective: "private objective",
        roundHistory: {
          count,
          ends,
        },
      });
      expect(f.inputs[0]?.objective.text).toContain("Use the existing target adapter.");
      if (count === 6) expect(f.inputs[0]?.objective.text).toContain('"created":true');
    }
  });

  it("stops a writer before input and names the missing follow-up until it is confirmed", async () => {
    const title = "Handle missing configuration";
    const parts = [{ title, text: "Report the missing path during setup." }];
    for (const phase of ["publication fails", "still missing", "confirmed"]) {
      const f = changed();
      f.launch.writer = true;
      if (phase === "publication fails") {
        f.launch.roundHistory = { count: 3, ends: [{ reason: "sent_back", headRevision: "b".repeat(40) }] };
        f.options.ask = async () => JSON.stringify({ advice: "Deliver the first part.", parts });
        f.options.split = async () => [false];
      } else {
        f.options.pendingSplit = async () => (phase === "still missing" ? { missing: [title] } : { parts });
      }
      const a = await f.open();
      await a.ready();
      if (phase === "confirmed") {
        await a.run(execution);
        expect(f.inputs).toHaveLength(1);
        expect(f.inputs[0]?.objective.text).toContain(parts[0]?.text ?? "");
        expect(f.inputs[0]?.objective.text).toContain("The original still includes every requirement");
      } else {
        await expect(a.run(execution)).rejects.toThrow("turn_lost");
        expect(f.inputs).toHaveLength(0);
        expect(f.errors).toContain("round_split_ticket_unconfirmed");
        expect(f.advice.join(" ")).toContain(title);
      }
      await a.end();
    }
  });

  it("does not split when recent rounds ended without changes", async () => {
    const f = changed();
    f.launch.writer = true;
    f.launch.roundHistory = {
      count: 3,
      ends: Array.from({ length: 3 }, () => ({ reason: "no_change_summary" })),
    };
    f.options.split = async () => expect.unreachable();
    f.options.ask = async ({ rules }) => {
      expect(rules).not.toContain("If size is the demonstrated cause");
      return JSON.stringify({ advice: "Split.", parts: [{ title: "Later work", text: "Move this out." }] });
    };
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    expect(f.inputs).toHaveLength(1);
    expect(f.inputs[0]?.objective.text).not.toContain("Later work");
  });

  it("gives the designer the diff of the sealed change a returned writer starts from", async () => {
    const { baseRevision, parentHead, mirror } = await prepareParentHead();
    const f = fixtureHost();
    const journalId = `journal-${"0".repeat(64)}`;
    cpSync(mirror, join(f.root, `${journalId}.git`), { recursive: true });
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision, start: { headRevision: parentHead, journalId } };
    f.state.head = parentHead;
    const previousBase = "1".repeat(40);
    const patch = "diff --git a/outside/writer.txt b/outside/writer.txt\n-base-out\n+writer-change\n";
    const mainPatch = "diff --git a/config b/config\n-old-target\n+new-target\n";
    const current = `${patch}+new-in-workspace\n`;
    const originalExec = f.options.containers.exec;
    f.options.containers.exec = async (...args) => {
      const result = await originalExec(...args);
      const { argv } = args[2];
      const main = argv.includes(previousBase) && argv.includes(baseRevision);
      if (result.ok && (main || (argv[0] === "sh" && argv.at(-1) === baseRevision))) {
        return ok({
          ...result.value,
          stdout: (async function* () {
            yield Buffer.from(main ? mainPatch : current);
          })(),
        });
      }
      return result;
    };
    const end = {
      reason: "sent_back",
      headRevision: parentHead,
      writerDiff: digestBytes(Buffer.from(patch)),
      durationMs: 1200,
      targetRevision: previousBase,
    };
    f.launch.roundHistory = { count: 12, ends: [...Array.from({ length: 11 }, () => end), { reason: "local_fix" }] };
    f.launch.designStartDiff = end.writerDiff;
    f.options.reproduction = {
      read: async (digest) => (digest === f.launch.designStartDiff ? Buffer.from(patch) : undefined),
      open: async () => expect.unreachable(),
    };
    const calls: unknown[] = [];
    f.options.ask = async ({ text }) => {
      calls.push(JSON.parse(text));
      return "Correct the writer change.";
    };
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    expect(calls).toEqual([
      expect.objectContaining({
        baseRevision,
        headRevision: parentHead,
        diff: current,
        roundHistory: f.launch.roundHistory,
        writerPatches: { [end.writerDiff]: patch },
        mainChanges: [{ from: previousBase, to: baseRevision, patch: mainPatch }],
      }),
    ]);
  });

  it("takes up the split of an interrupted round, and designs a later round anew", async () => {
    const parts = [{ title: "Document setup", text: "Explain the configuration." }];
    let asked = 0;
    const splits: number[] = [];
    let root: string | undefined;
    for (const count of [3, 3, 6]) {
      const f = fixtureHost();
      // The next attempt finds the saved design in the same folder.
      for (const file of root ? readdirSync(root).filter((name) => name.startsWith("round-design-")) : [])
        cpSync(join(root ?? "", file), join(f.root, file));
      root = f.root;
      f.launch.writer = true;
      f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
      f.state.head = f.launch.workspace.baseRevision;
      f.launch.roundHistory = { count, ends: [{ reason: "sent_back", headRevision: "b".repeat(40) }] };
      f.options.split = async ({ round }) => {
        splits.push(round);
        return [true];
      };
      f.options.ask = async ({ rules }) => {
        if (!rules.includes("why the work keeps returning")) return '{"extra":false}';
        asked += 1;
        return JSON.stringify({ advice: "Deliver the first part.", parts });
      };
      const a = await f.open();
      await a.ready();
      await a.run(execution);
      await a.end();
      expect(f.inputs[0]?.objective.text).toContain('"title":"Document setup"');
      expect(f.inputs[0]?.objective.text).toContain('"created":true');
    }
    expect(splits).toEqual([3, 3, 6]);
    expect(asked).toBe(2);
  });

  it("withholds protected design advice before starting the writer", async () => {
    const f = fixtureHost();
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
    f.state.head = f.launch.workspace.baseRevision;
    f.launch.roundHistory = { count: 3, ends: [{ reason: "sent_back" }] };
    f.options.accountEmails = [secondEmail];
    f.options.ask = async () => `Send it to ${secondEmail}`;
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    expect(f.errors).toContain("round_design_failed");
    expect(f.inputs[0]?.objective.text).toBe("private objective");
  });

  // Losing the clone must never lose a checked commit needed for shipping.
  it("freezes the sandbox, checks the commit, and keeps only the mirror after teardown", async () => {
    const f = changed();
    let saved: { mirror: string; summary: ChangeSummary; diff: Uint8Array } | undefined;
    f.options.stage = async (_id, summary, diff, mirror) => {
      saved = { mirror, summary, diff };
      f.steps.push("stage");
    };
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    expect(f.specs[0]?.prompt ?? "").toMatch(
      /every 3 minutes.*another part.*Progress: writing tests \| 60% \| 15 min.*up or down/,
    );
    expect(f.specs[0]?.prompt ?? "").toMatch(/Commit your work/);
    expect(f.specs[0]?.prompt ?? "").toMatch(
      /subject.*two to six short sentences.*own instructions.*## .*whole change/,
    );
    expect(f.specs[0]?.prompt ?? "").toMatch(/ticket's code, a link to it or any of its text/);
    if (!f.state.head) expect.unreachable();
    expect(result.wipCommit).toBe(f.state.head);
    await a.end();
    if (!saved) expect.unreachable();
    expect(saved.summary.headRevision).toBe(f.state.head);
    expect(saved.summary.diffDigest).toBe(hash(Buffer.from(saved.diff).toString()));
    expect(git(saved.mirror, "cat-file", "-t", f.state.head)).toBe("commit");
    if (existsSync(f.workspace)) expect.unreachable();
    expect(f.steps.slice(-7)).toStrictEqual([
      "stop",
      "stage",
      "remove-sandbox",
      "empty",
      "remove-empty",
      "network",
      "workspace",
    ]);
    if (f.sandboxes[1]?.workspace !== "isolated_clone") expect.unreachable();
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
    it(`a second attempt starts from the first one's commit and ${does}`, async () => {
      const first = changed();
      let mirror = "";
      first.options.stage = async (_id, _summary, _diff, path) => {
        mirror = path;
      };
      const a = await first.open();
      await a.ready();
      await a.run(execution);
      await a.end();
      const { head: earlier } = first.state;
      if (!(earlier && first.launch.workspace)) expect.unreachable();

      const f = fixtureHost();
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
        if (!request.repository) expect.unreachable();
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
      expect(given).toStrictEqual([{ path: join(f.root, `${journalId}.git`), baseRevision: earlier }]);
      if (corrects || continued) {
        expect(result.wipCommit).toBe(f.state.head);
        expect(summary).toMatchObject({
          repository: "repo",
          baseRevision: first.launch.workspace.baseRevision,
          headRevision: f.state.head,
          commitCount: files.length,
        });
        expect<unknown>(summary?.files.map(({ path }) => path)).toStrictEqual(files);
      } else {
        if (result.wipCommit !== undefined) expect.unreachable();
        if (summary !== undefined) expect.unreachable();
        expect(f.errors).toStrictEqual(["no_commit"]);
      }
      await b.end();
    });

  // Why: the agent wrote the address into its commit, so it has it. Another try could commit it in another form.
  it("a commit with another account address ends the turn for good", async () => {
    const f = changed(secondEmail);
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toThrow(
      expect.toSatisfy((error: { details?: { reason?: string }[] }) => {
        if (error.details?.[0]?.reason !== "protected_value_shown") expect.unreachable();
        return true;
      }),
    );
    if (f.steps.includes("stage")) expect.unreachable();
  });

  // Why: a push still reads the mirror of an item at work. Deleting that one loses the change, and deleting none fills the disk.
  it("a mirror goes once its item has ended, and one that nothing names stays", async () => {
    const f = changed();
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    await a.end();
    mkdirSync(join(f.root, "unknown.git"));
    const mirrors = () => readdirSync(f.root).filter((name) => name.endsWith(".git"));
    if (mirrors().length !== 2) expect.unreachable();
    const { runId } = execution.fence;
    const asked: string[][] = [];
    const unknown = await removeEndedMirrors(f.root, async (runIds) => {
      asked.push([...runIds]);
      return [];
    });
    expect([asked, unknown, mirrors().length]).toStrictEqual([[[runId]], ["unknown"], 2]);
    await expect(removeEndedMirrors(f.root, () => Promise.reject(new Error("no_live_answer")))).rejects.toThrow();
    if (mirrors().length !== 2) expect.unreachable();
    await removeEndedMirrors(f.root, async () => [runId]);
    expect(mirrors()).toStrictEqual(["unknown.git"]);
  });

  it("publishes and revokes a loopback proxy grant without attaching the proxy to a network", async () => {
    const f = fixtureHost();
    const settingsFile = join(f.root, "settings.json");
    const read = () => JSON.parse(readFileSync(settingsFile, "utf8"));
    f.options.proxy = { port: 9123, settingsFile };
    f.options.repository = async () => ({ path: f.workspace, hosts: "any" });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    f.options.containers.inspectNetwork = async () => expect.unreachable();
    const a = await f.open();
    await a.ready();
    const env = f.sandboxes[0]?.env;
    if (!env?.HTTPS_PROXY) expect.unreachable();
    const { username } = new URL(env.HTTPS_PROXY);
    const url = `http://${username}:@127.0.0.1:9123`;
    expect(env).toMatchObject({ HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url });
    expect(read()).toStrictEqual({
      version: 1,
      runs: [{ tokenSha256: hash(username).slice(7), proxyAddress: "127.0.0.1", hosts: "any" }],
    });
    await a.end();
    expect(read()).toStrictEqual({ version: 1, runs: [] });
    expect(f.steps).not.toContain("connect");
    expect(f.steps).not.toContain("disconnect");
  });

  // A refused launch must also withdraw the network grant and preserve unrelated entries.
  for (const fails of [false, true])
    it(`proxy entry is scoped to the run, start failure ${fails}`, async () => {
      const f = fixtureHost();
      const file = join(f.root, "settings.json");
      const other = { tokenSha256: "1".repeat(64), proxyAddress: "172.20.0.2", hosts: ["example.org"] };
      const initial = { version: 1, runs: [other] };
      writeFileSync(file, JSON.stringify(initial));
      const read = () => JSON.parse(readFileSync(file, "utf8"));
      f.options.proxy = { containerId: "proxy", settingsFile: file };
      const npmRegistry = { url: "https://packages.example.org/npm/", credential: "team-read", privateNetwork: true };
      f.options.repository = async () => ({ path: f.workspace, hosts: [], npmRegistry });
      f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
      if (fails)
        f.options.containers.start = async () => {
          throw new Error(f.root);
        };
      const a = await f.open();
      const result = await a.calls["session.provision.v1"](f.receipt);
      const env = f.sandboxes[0]?.env;
      if (!env?.HTTPS_PROXY) expect.unreachable();
      const url = new URL(env.HTTPS_PROXY);
      if (url.host !== "172.19.0.2:8080") expect.unreachable();
      expect(env.HTTP_PROXY).toBe(url.href.slice(0, -1));
      expect(JSON.stringify(env)).not.toContain(npmRegistry.credential);
      for (const bypass of [env.NO_PROXY, env.no_proxy]) {
        expect(bypass?.split(",")).toEqual(["localhost", "127.0.0.1", "::1", "[::1]"]);
        const destination = (request: string) => {
          const target = new URL(request);
          return bypass?.split(",").includes(target.hostname) ? target.host : new URL(env.HTTP_PROXY ?? "").host;
        };
        expect(destination("http://localhost:3000")).toBe("localhost:3000");
        expect(destination("http://127.0.0.1:3000")).toBe("127.0.0.1:3000");
        expect(destination("http://[::1]:3000")).toBe("[::1]:3000");
        expect(destination("http://localhost.example:3000")).toBe(url.host);
      }
      if (!fails) {
        if (result.variant !== "ready") expect.unreachable();
        if (!(hash(url.username) !== result.tokenHash)) expect.unreachable();
        expect(read().runs[1]).toStrictEqual({
          tokenSha256: hash(url.username).slice(7),
          hosts: [],
          npmRegistry,
          proxyAddress: "172.19.0.2",
        });
        await a.end();
      } else if (result.variant !== "provision_failed") expect.unreachable();
      expect(read()).toStrictEqual(initial);
      if (!f.steps.includes("disconnect")) expect.unreachable();
    });

  // Why: an agent that is told there is no network never installs the packages, so it can't run the repository's checks.
  for (const [hosts, says] of [
    [[], /There is no network\.$/],
    ["any", /internet is reachable over HTTP and HTTPS.*This computer, the local network and cloud metadata/],
    [["registry.npmjs.org", "github.com"], /The network allows only HTTPS to registry\.npmjs\.org, github\.com\.$/],
  ] as const)
    it(`the agent is told what its network allows, with ${hosts === "any" ? hosts : hosts.length} hosts`, async () => {
      const f = changed();
      const settingsFile = join(f.root, "settings.json");
      f.options.proxy = { containerId: "proxy", settingsFile };
      f.options.repository = async () => ({ path: f.workspace, hosts });
      let listed = "";
      let granted: unknown;
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        listed = await askTools(f, "tools/list");
        granted = existsSync(settingsFile)
          ? JSON.parse(readFileSync(settingsFile, "utf8")).runs.map((run: { hosts: unknown }) => run.hosts)
          : [];
        yield { type: "turn.completed", stopReason: "end" };
      };
      const a = await f.open();
      await a.ready();
      await a.run(execution);
      const { tools } = JSON.parse(listed).result;
      expect(tools.find(({ name }: { name: string }) => name === "run").description).toMatch(says);
      expect(granted).toStrictEqual(hosts.length ? [hosts] : []);
      const env = f.sandboxes[0]?.env;
      if (hosts === "any") {
        if (!env?.HTTP_PROXY || !env.HTTPS_PROXY) expect.unreachable();
        expect(env.http_proxy).toBe(env.HTTP_PROXY);
        expect(env.https_proxy).toBe(env.HTTPS_PROXY);
      } else {
        expect(env).not.toHaveProperty("http_proxy");
        expect(env).not.toHaveProperty("https_proxy");
      }
      await a.end();
    });

  // A remote address cannot become a host Git invocation.
  it("repository resolution accepts only a local path", async () => {
    const f = fixtureHost();
    f.options.repository = async () => ({ path: "https://example.org/repo", hosts: [] });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "local_repository_required")
      expect.unreachable();
    expect(f.steps).toStrictEqual([]);
  });

  // Nobody would ever ask for the mirror of a turn that was not sealed, and it can hold unchecked content.
  for (const end of ["stopped", "killed"])
    it(`a worker ${end} during the check leaves no mirror`, async () => {
      const f = changed();
      const checking = Promise.withResolvers<void>();
      const held = Promise.withResolvers<void>();
      f.options.stage = () => {
        checking.resolve();
        return held.promise;
      };
      const a = await f.open();
      await a.ready();
      const lost = expect(a.run(execution)).rejects.toThrow();
      await checking.promise;
      async function stop() {
        const ended = a.end();
        held.resolve();
        await Promise.all([lost, ended]);
      }
      if (end === "stopped") await stop();
      else await f.open();
      expect(
        readdirSync(f.root, { recursive: true }).filter(
          (name) => String(name).endsWith(".git") && name !== "work/.git",
        ),
      ).toStrictEqual([]);
      if (end === "killed") await stop();
    });

  it("a held change names only the rule and a clean filename in the log and journal", async () => {
    for (const [mode, path, value] of [
      ["clean", "file", "key = invented-42"],
      ["flagged", "file", "key = invented-42"],
      ["suffix", "FILE.ts", "key = invented-42\nkey = invented-file"],
      ["separator", "12/34.ts", "key = invented-12~34"],
      ["punctuation", "12-34.ts", "key = invented-12-34"],
    ] as const) {
      const unsafe = mode !== "clean";
      const f = changed(value, path);
      const output = f.options.output;
      f.options.output = (receipt) => ({
        ...output(receipt),
        scanner: {
          scan: async (bytes) => {
            const lines = Buffer.from(bytes).toString().split("\n");
            return ok(
              lines.flatMap((text, i) =>
                text.includes("invented-") || (mode === "flagged" && text === "file")
                  ? [{ kind: "rule", rule: "example", startLine: i + 1, endLine: i + 1, startColumn: 1, endColumn: 18 }]
                  : [],
              ),
            );
          },
        },
      });
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      expect(await a.read()).toMatchObject({
        loss: { reason: "secret_detected", scanDetail: unsafe ? "example" : "example:file" },
      });
      expect(f.advice).toContain(unsafe ? "example" : 'example "file"');
    }
  });

  it("a scan refusal names the affected file in a multi-file change without the content", async () => {
    const f = changed("unreadable payload", "src/file.ts");
    writeFileSync(join(f.workspace, "README.md"), "clean change");
    git(f.workspace, "add", "README.md");
    git(f.workspace, "commit", "--amend", "--no-edit");
    f.state.head = git(f.workspace, "rev-parse", "HEAD");
    const output = f.options.output;
    f.options.output = (receipt) => ({
      ...output(receipt),
      scanner: {
        scan: async (bytes) =>
          Buffer.from(bytes).includes("unreadable payload") ? err({ kind: "decode-depth-exceeded", limit: 2 }) : ok([]),
      },
    });
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    expect(await a.read()).toMatchObject({
      loss: { reason: "change_unscannable", scanDetail: "decode-depth-exceeded:src~file.ts" },
    });
    expect(f.steps).not.toContain("stage");
  });

  it("retries a scanner startup failure while keeping the same writer turn", async () => {
    const f = changed("clean payload");
    const output = f.options.output;
    let interrupted = false;
    f.options.output = (receipt) => ({
      ...output(receipt),
      scanner: {
        scan: async (bytes) => {
          if (!interrupted && Buffer.from(bytes).includes("clean payload")) {
            interrupted = true;
            return err({ kind: "spawn-failed", code: "EAGAIN" });
          }
          return ok([]);
        },
      },
    });
    const a = await f.open();
    await a.ready();
    expect((await a.run(execution)).variant).toBe("completed");
    expect(interrupted).toBe(true);
    expect(f.steps.filter((step) => step === "stage")).toHaveLength(1);
  });

  // A record that could not be written names no mirror, so nobody would ever remove it.
  it("a failed seal takes the mirror with it", async () => {
    const f = changed();
    const { rename } = fs;
    let staged = false;
    f.options.stage = async () => {
      staged = true;
    };
    spyOn(fs, "rename").mockImplementation(async (...args: Parameters<typeof rename>) => {
      if (staged && String(args[1]).endsWith(".json")) {
        staged = false;
        throw new Error("disk");
      }
      return rename(...args);
    });
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    const found = await a.read();
    if (!(found.variant === "found" && found.phase === "lost")) expect.unreachable();
    expect(readdirSync(f.root).filter((name) => name.endsWith(".git"))).toStrictEqual([]);
  });

  // Why: a writer that splits work into parts may not have made a commit yet before handing off to helpers.
  it("a writer may end with a staged delegation request and no commit", async () => {
    const f = fixtureHost();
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
    if (result.variant !== "completed") expect.unreachable();
    if (result.wipCommit !== undefined) expect.unreachable();
    expect(result.stagedRequests).toStrictEqual(staged);
    expect(f.errors).toStrictEqual([]);
    expect(readdirSync(f.root).filter((name) => name.endsWith(".git"))).toStrictEqual([]);
  });

  // Why: a helper starts from the last accepted head with base B, checks only its own commits against its paths,
  // keeps a scanned report, and may finish report-only with no commit.
  it("a helper commits inside its paths with a report, or finishes report-only without a commit", async () => {
    const parent = await prepareParentHead();
    const delegation = {
      variant: "helper" as const,
      parentRunId,
      partIndex: 0,
      allowedPaths: ["inside/**"],
    };

    const committed = delegatedHost(parent, delegation, (ws) => {
      writeFileSync(join(ws, "inside", "part.txt"), "helper-work");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "helper part");
      writeFileSync(join(ws, "inside", "scratch.txt"), "uncommitted helper scratch");
      writeFileSync(join(ws, "inside", "staged.txt"), "staged helper addition");
      git(ws, "add", "inside/staged.txt");
    });
    const exec = committed.options.containers.exec;
    committed.options.containers.exec = async (id, scope, command) => {
      const result = await exec(id, scope, command);
      if (!result.ok || !command.argv.includes("--porcelain=v1")) return result;
      return ok({
        ...result.value,
        stdout: (async function* () {
          yield Buffer.from("A  inside/staged.txt\0?? inside/scratch.txt\0");
        })(),
      });
    };
    committed.state.reply = "Implemented inside/part.txt";
    let summary: ChangeSummary | undefined;
    committed.options.stage = async (_id, s) => {
      summary = s;
    };
    const h1 = await committed.open();
    await h1.ready();
    const r1 = await h1.run(execution);
    await h1.end();
    if (r1.variant !== "completed") expect.unreachable();
    expect(r1.wipCommit).toBe(committed.state.head);
    expect(summary?.baseRevision).toBe(parent.baseRevision);
    expect(summary?.files.map(({ path }) => path).sort()).toStrictEqual(["inside/part.txt", "outside/writer.txt"]);
    expect(committed.inputs).toHaveLength(2);
    expect(committed.inputs[1]?.objective.text).toContain(
      'New files are still uncommitted:\n"inside/staged.txt"\n"inside/scratch.txt"',
    );
    expect(committed.errors).toContain("new_files_uncommitted");
    const parked = readdirSync(committed.root, { recursive: true, encoding: "utf8" }).find(
      (path) => path.startsWith("runs/kept/") && path.endsWith("/inside/scratch.txt"),
    );
    if (!parked) expect.unreachable();
    expect(readFileSync(join(committed.root, parked), "utf8")).toBe("uncommitted helper scratch");
    expect(readFileSync(join(committed.root, dirname(parked), "staged.txt"), "utf8")).toBe("staged helper addition");
    const [report] = committed.kept;
    expect(report).toContain("The helper left uncommitted files");
    expect(report).toContain("Implemented inside/part.txt");
    expect(committed.released).toStrictEqual([]);
    const journal1 = JSON.parse(readFileSync(join(committed.root, `${r1.journalRef}.json`), "utf8")) as {
      reportDigest?: string;
      summaryDigest?: string;
    };
    expect(journal1.reportDigest).toBe(hash(report ?? ""));
    if (!journal1.summaryDigest) expect.unreachable();

    const reportOnly = delegatedHost(parent, delegation, () => {});
    reportOnly.state.reply = "Checked files, no edits needed";
    const h2 = await reportOnly.open();
    await h2.ready();
    const r2 = await h2.run(execution);
    await h2.end();
    if (r2.variant !== "completed") expect.unreachable();
    if (r2.wipCommit !== undefined) expect.unreachable();
    expect(reportOnly.errors).toStrictEqual([]);
    expect(reportOnly.kept).toStrictEqual(["Checked files, no edits needed"]);
    expect(reportOnly.released).toStrictEqual([]);
    const journal2 = JSON.parse(readFileSync(join(reportOnly.root, `${r2.journalRef}.json`), "utf8")) as {
      reportDigest?: string;
      summaryDigest?: string;
    };
    expect(journal2.reportDigest).toBe(hash("Checked files, no edits needed"));
    if (journal2.summaryDigest !== undefined) expect.unreachable();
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
    it(`helper seal refuses ${label} with out_of_scope and keeps nothing`, async () => {
      const parent = await prepareParentHead();
      const f = delegatedHost(
        parent,
        { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
        mutate,
      );
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution)).rejects.toThrow(
        expect.toSatisfy((error: { details?: { reason?: string }[] }) => {
          if (error.details?.[0]?.reason !== "out_of_scope") expect.unreachable();
          return true;
        }),
      );
      if (f.steps.includes("stage")) expect.unreachable();
      expect(f.kept).toStrictEqual([]);
      await a.end();
    });
  }

  // Why: an exposed protected value stops the whole ticket even when a helper also wrote out of scope.
  it("protected value scan runs before helper scope refusal", async () => {
    const parent = await prepareParentHead();
    const f = delegatedHost(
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
    await expect(a.run(execution)).rejects.toThrow(
      expect.toSatisfy((error: { details?: { reason?: string }[] }) => {
        if (error.details?.[0]?.reason !== "protected_value_shown") expect.unreachable();
        return true;
      }),
    );
    await a.end();
  });

  // Why: the closing writer may adopt the last accepted helper head unchanged as the stage's single final change.
  it("a closing run adopts an unchanged in-pass head with its own mirror and summary", async () => {
    const parent = await prepareParentHead();
    const f = delegatedHost(parent, { variant: "closing", parentRunId }, () => {});
    let saved: { summary: ChangeSummary; mirror: string } | undefined;
    f.options.stage = async (_id, summary, _diff, mirror) => {
      saved = { summary, mirror };
    };
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    await a.end();
    if (result.variant !== "completed") expect.unreachable();
    expect(result.wipCommit).toBe(parent.parentHead);
    expect(saved?.summary.baseRevision).toBe(parent.baseRevision);
    expect(saved?.summary.headRevision).toBe(parent.parentHead);
    if (!(saved && existsSync(saved.mirror))) expect.unreachable();
  });

  // Why: an existing symlink in the commit tree must not let a helper link escape scope, and symlink cycles must fail.
  it("helper symlink traversal through an existing tree link or cycle is refused while a plain link passes", async () => {
    const parent = await prepareParentHead();
    // Seed an existing base symlink inside/alias -> ../outside in the parent head.
    const baseWithLink = delegatedHost(parent, { variant: "closing", parentRunId }, (ws) => {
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
    if (setupRes.variant !== "completed") expect.unreachable();
    if (!setupRes.wipCommit) expect.unreachable();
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
        aliasedParent,
        { variant: "helper", parentRunId, partIndex: 0, allowedPaths: ["inside/**"] },
        mutate,
      );
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution), label).rejects.toThrow(
        expect.toSatisfy((error: { details?: { reason?: string }[] }) => error.details?.[0]?.reason === "out_of_scope"),
      );
      expect(f.kept).toStrictEqual([]);
      await a.end();
    }

    // Plain link to a regular file inside allowedPaths is still accepted.
    const okHost = delegatedHost(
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
    if (res.variant !== "completed") expect.unreachable();
    expect(res.wipCommit).toBe(okHost.state.head);
  });

  // Why: helper transcripts must never be stored before checks pass, and a pattern secret in the report must be
  // reported as a secret even when the commit is also out of scope.
  it("helper pattern-only secret in report is withheld before path scope check and stores no transcript", async () => {
    const parent = await prepareParentHead();
    const f = delegatedHost(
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
    await expect(a.run(execution)).rejects.toThrow(
      expect.toSatisfy((error: { details?: { reason?: string }[] }) => {
        if (error.details?.[0]?.reason !== "report_withheld") expect.unreachable();
        return true;
      }),
    );
    expect(f.released).toStrictEqual([]);
    expect(f.kept).toStrictEqual([]);
    if (f.steps.includes("stage")) expect.unreachable();
    await a.end();
  });

  // Why: after a late remark forces a restart, an unchanged final turn must preserve and re-seal the helper's earlier commit.
  it("helper restart after late remark keeps and re-seals its earlier commit when the last turn adds nothing", async () => {
    const parent = await prepareParentHead();
    const turn1 = delegatedHost(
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
    if (r1.variant !== "completed") expect.unreachable();
    if (!r1.wipCommit) expect.unreachable();

    // Turn 2 restarts from the helper's own commit (continueFrom) while startHead remains the original delegated head.
    const turn2 = delegatedHost(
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
    if (r2.variant !== "completed") expect.unreachable();
    expect(r2.wipCommit).toBe(r1.wipCommit);
    expect(resealed?.summary.headRevision).toBe(r1.wipCommit);
    expect(resealed?.summary.baseRevision).toBe(parent.baseRevision);
    if (!(resealed && existsSync(resealed.mirror))) expect.unreachable();
    const j2 = JSON.parse(readFileSync(join(turn2.root, `${r2.journalRef}.json`), "utf8")) as {
      summaryDigest?: string;
      reportDigest?: string;
    };
    if (!j2.summaryDigest) expect.unreachable();
    expect(j2.reportDigest).toBe(hash("Reviewed remark, earlier commit is complete"));
  });

  // Why: a report-only helper must provide non-blank text, while a helper that commits may leave report text empty.
  it("report-only helper refuses blank text while a committed helper allows empty text", async () => {
    const parent = await prepareParentHead();
    const delegation = { variant: "helper" as const, parentRunId, partIndex: 0, allowedPaths: ["inside/**"] };

    for (const blank of ["", "   \n\t  "]) {
      const empty = delegatedHost(parent, delegation, () => {});
      empty.state.reply = blank;
      const h = await empty.open();
      await h.ready();
      await expect(h.run(execution)).rejects.toThrow(
        expect.toSatisfy((error: { details?: { reason?: string }[] }) => {
          if (error.details?.[0]?.reason !== "invalid_report") expect.unreachable();
          return true;
        }),
      );
      expect(empty.kept).toStrictEqual([]);
      await h.end();
    }

    const committed = delegatedHost(parent, delegation, (ws) => {
      writeFileSync(join(ws, "inside", "part.txt"), "work");
      git(ws, "add", ".");
      git(ws, "commit", "-qm", "work");
    });
    committed.state.reply = "";
    const h = await committed.open();
    await h.ready();
    const res = await h.run(execution);
    await h.end();
    if (res.variant !== "completed") expect.unreachable();
    expect(res.wipCommit).toBe(committed.state.head);
    expect(committed.kept).toStrictEqual([""]);
    const j = JSON.parse(readFileSync(join(committed.root, `${res.journalRef}.json`), "utf8")) as {
      reportDigest?: string;
    };
    expect(j.reportDigest).toBe(hash(""));
  });
});
