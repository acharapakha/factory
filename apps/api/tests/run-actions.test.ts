import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { workspaceEditor } from "@acharapakha/factory-connectors/workspace-clone";
import { validateFence, validateLogicalTurn, validateOpenRunFolderInput } from "@acharapakha/factory-contracts";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { memoryRepositories, openMemoryProject } from "@acharapakha/factory-platform-db/started-service-store";
import { runActionBindings } from "../src/bindings/run-actions.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";

function factory() {
  const root = privateRoot();
  const project = openMemoryProject();
  const { projectId } = project;
  const { database, grant } = memoryRepositories("owner", project, []);
  grant(1);
  project.grants.set("member", 2);
  const launches: string[][] = [];
  const folders = workspaceEditor(root, {
    platform: "darwin",
    applications: [root],
    execute: async (file, args) => {
      if (file === "/usr/bin/mdls")
        return {
          stdout: args.at(-1)?.endsWith("Cursor.app") ? "2026-03-02 12:00:00 +0000" : "2026-03-01 12:00:00 +0000",
        };
      launches.push([file, ...args]);
      return { stdout: "" };
    },
  });
  const send = serveSdk(
    {
      clientAuth: (token) => ({ authenticate: async () => ({ ok: true, value: principal(token.slice(6)) }) }),
      checks: { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } },
    },
    runActionBindings(database, async (who) => who.accountId === "owner", folders, true),
  );
  const workspace = (id: string) => join(root, "projects", projectId, "runs", id, "workspace");
  function recordTurn(runId: string, generation: number, sequence: number) {
    project.spendAttempts.push({
      item_id: "item",
      run_id: runId,
      generation: String(generation),
      logical_turn_seq: String(sequence),
      traversal_id: "visit",
      stage_id: null,
      review: false,
      provider: "program",
      model: "model",
      received_at: null,
      new_input_tokens: null,
    });
  }
  function add(
    runId: string,
    state: "idle" | "in_turn" | "completed" | "provisioning" | "recovering" | "awaiting_input" | "suspended",
    part = "wrote",
  ) {
    const fence = { runId, generation: 1, attemptId: "attempt" };
    const turn = { projectId, assignmentId: runId, logicalTurnSeq: 1 };
    if (!validateFence(fence) || !validateLogicalTurn(turn)) throw new Error();
    const run = {
      fence,
      state: {
        runId: fence.runId,
        tag: state,
        ...(state === "suspended" && { provisioned: true }),
        ...((state === "recovering" || state === "in_turn") && { turn, attachActive: false }),
      },
      ...(state === "in_turn" && { reservation: { fence, logicalTurn: turn } }),
    };
    project.runs.set(runId, run);
    project.spendRuns.push({
      item_id: "item",
      run_id: runId,
      state,
      part,
      program: "program",
      model: null,
      started_at: null,
      ended_at: null,
      reason: null,
      changed: false,
      objection: false,
      task: null,
      interrupt: null,
    });
    mkdirSync(workspace(runId), { recursive: true });
    if (state !== "provisioning") recordTurn(runId, 1, 1);
    return run;
  }
  function client(who: string) {
    const sdk = createClient({ baseUrl, projectId, token: `token-${who}` });
    return {
      actions: sdk.getRunActions,
      async open(runId?: string, editor?: string) {
        const input = { requestId: crypto.randomUUID(), targetProjectId: projectId, itemId: "item", runId, editor };
        if (!validateOpenRunFolderInput(input)) throw new Error();
        return (await sdk.openRunFolder(input)).answer;
      },
    };
  }
  return { root, projectId, launches, workspace, add, recordTurn, client, owner: client("owner"), send };
}

describe("local run actions", () => {
  afterEach(closeFixtures);

  it("offers a working run from any directory and opens only the selected agent's files", async () => {
    const { root, projectId, add, owner, launches, workspace } = factory();
    for (const app of ["Cursor.app", "Visual Studio Code.app"]) mkdirSync(join(root, app));
    add("first", "in_turn");
    const { attachCommand, canOpen } = await owner.actions("first");
    expect(canOpen).toBe(true);
    expect(attachCommand).toStartWith(`'${process.execPath}' '/`);
    expect(attachCommand).toEndWith(`/apps/cli/src/main.ts' '--project' '${projectId}' 'attach' 'first'`);
    expect(await owner.open()).toMatchObject({ variant: "opened", editor: "Cursor", runId: "first" });
    add("second", "idle", "reviewed");
    expect(await owner.open()).toMatchObject({
      variant: "refused",
      reason: expect.stringMatching(/program writer first.*program reviewer second/),
    });
    expect(await owner.open("second", "code")).toMatchObject({ variant: "opened", editor: "Visual Studio Code" });
    expect(launches).toEqual([
      ["/usr/bin/open", "-a", join(root, "Cursor.app"), workspace("first")],
      ["/usr/bin/open", "-a", join(root, "Visual Studio Code.app"), workspace("second")],
    ]);
  });

  it("keeps the fresh clone closed while a resumed run already says idle", async () => {
    const { add, recordTurn, owner, launches } = factory();
    const run = add("writer", "idle");
    const resumed = { runId: "writer", generation: 3, attemptId: "resumed" };
    if (!validateFence(resumed)) throw new Error();
    run.fence = resumed;
    recordTurn("another-run", 3, 1);
    expect((await owner.actions("writer")).canOpen).toBe(false);
    expect(await owner.open()).toEqual({
      variant: "refused",
      reason: "This agent's folder is still being prepared.",
    });
    expect(launches).toBeEmpty();

    recordTurn("writer", 3, 2);
    expect((await owner.actions("writer")).canOpen).toBe(true);
    expect(await owner.open("writer")).toMatchObject({ variant: "opened", runId: "writer" });
  });

  it("keeps a provisioned folder open when suspended before the new attempt's first turn", async () => {
    const { add, owner } = factory();
    const run = add("writer", "suspended");
    const fresh = { runId: "writer", generation: 2, attemptId: "fresh" };
    if (!validateFence(fresh)) throw new Error();
    run.fence = fresh;
    expect((await owner.actions("writer")).canOpen).toBe(true);
    expect(await owner.open("writer")).toMatchObject({ variant: "opened", runId: "writer" });
  });

  it("tries only the newest unfinished run when nobody is working", async () => {
    const { add, owner, launches, workspace } = factory();
    add("older", "awaiting_input");
    add("newer", "awaiting_input");
    add("done", "completed");
    const actions = await owner.actions("done");
    expect(actions.canOpen).toBe(false);
    expect(actions.attachCommand).toBeUndefined();
    expect(await owner.open("done")).toEqual({ variant: "refused", reason: "This run has already ended." });
    expect(await owner.open()).toMatchObject({ variant: "opened", runId: "newer", editor: "Finder" });
    rmdirSync(workspace("newer"));
    expect(await owner.open()).toEqual({ variant: "refused", reason: "This item has no remaining workspace folder." });
    for (const state of ["provisioning", "recovering"] as const) {
      add(state, state);
      expect((await owner.actions(state)).canOpen).toBe(false);
      expect(await owner.open(state)).toEqual({
        variant: "refused",
        reason: "This agent's folder is still being prepared.",
      });
    }
    expect(launches).toEqual([["/usr/bin/open", "-a", "Finder", workspace("newer")]]);
  });

  it("denies a member both operations and refuses a remote owner even with a matching Host", async () => {
    const { add, client, send, projectId, launches } = factory();
    add("first", "idle");
    const member = client("member");
    for (const call of [member.actions("first"), member.open()])
      await expect(call).rejects.toMatchObject({ problem: { code: "access_denied" } });
    const remote = send.begin(`/v1/projects/${projectId}/runs/first/actions`, {
      headers: { authorization: "Bearer token-owner" },
    });
    remote.request.socket.remoteAddress = "192.0.2.1";
    remote.finish();
    expect(await (await remote.reply).json()).toMatchObject({ code: "access_denied" });
    expect(launches).toBeEmpty();
  });
});
