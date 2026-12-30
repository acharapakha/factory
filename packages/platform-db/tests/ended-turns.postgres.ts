import { afterEach, describe, expect, it } from "bun:test";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  checkRunTokenBinding,
  readAgentRecords,
  readRunState,
  readTogether,
  recordTurnUsage,
  recoverStageTurns,
  releaseLostAgent,
} from "../src/index.ts";
import { closeLiveProjects, openProject, startRun } from "./live-run.ts";

async function release(context: Parameters<typeof readAgentRecords>[0], runId: string, clean: boolean) {
  const candidate = (await readAgentRecords(context, [])).find((run) => run.runId === runId);
  if (!candidate) expect.unreachable("The lost run still holds its turn");
  return releaseLostAgent(context, candidate, async () => clean);
}

describe("ended turns", () => {
  afterEach(closeLiveProjects);

  it("a replacement reserves the next turn after the previous run ends", async () => {
    const project = await openProject();
    const { context, asOwner } = project;
    const first = await startRun(project, "first");
    const sameTicket = { item: "first", assignment: "first" };
    await expect(startRun(project, "competing", sameTicket)).rejects.toThrow(/turn_already_reserved/);
    await asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      first.runId,
      JSON.stringify({ runId: first.runId, tag: "failed", reason: "recovery_exhausted" }),
    ]);
    await expect(startRun(project, "still-held", sameTicket)).rejects.toThrow(/turn_already_reserved/);
    expect(await release(context, first.runId, true)).toBe(true);
    const next = await startRun(project, "next", sameTicket);
    expect(next.logicalTurn.logicalTurnSeq - first.logicalTurn.logicalTurnSeq).toBe(1);
    expect((await readRunState(context, first.runId))?.turn).toBeNull();
    expect((await readRunState(context, next.runId))?.turn).toStrictEqual({
      logicalTurn: next.logicalTurn,
      fence: next.fence,
    });
  });

  it("only confirmed closure lets a replacement take a stranded turn", async () => {
    const project = await openProject();
    const { asOwner, context, projectId } = project;
    const first = await startRun(project, "stranded");
    await asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      first.runId,
      JSON.stringify({ runId: first.runId, tag: "in_turn", attachActive: false, turn: first.logicalTurn }),
    ]);
    const state = () => readRunState(context, first.runId);
    const binding = {
      projectId,
      fence: first.fence,
      assemblyDigest: first.receipt.assemblyDigest,
      tokenHash: digestBytes(Buffer.from(first.token)),
    };
    const before = await state();
    const sameTicket = { item: "stranded", assignment: "stranded" };
    await expect(startRun(project, "competing", sameTicket)).rejects.toThrow(/turn_already_reserved/);
    expect(await release(context, first.runId, false)).toBe(false);
    expect(await state()).toStrictEqual(before);
    expect(await checkRunTokenBinding(context, binding)).toBe("bound");
    expect(await release(context, first.runId, true)).toBe(true);
    const next = await startRun(project, "replacement", sameTicket);
    expect(next.logicalTurn.logicalTurnSeq - first.logicalTurn.logicalTurnSeq).toBe(1);
    expect(await state()).toMatchObject({
      active: false,
      ended: true,
      state: { tag: "failed", reason: "recovery_exhausted" },
      turn: null,
    });
    expect(await checkRunTokenBinding(context, binding)).toBe("attempt_superseded");
  });

  // A run can store its failure and die before giving back the turn. Its stage can already be gone.
  for (const active of [true, false])
    it(`a closed run gives back its turn with a ${active ? "held" : "released"} claim`, async () => {
      const project = await openProject();
      const { context, projectId, asOwner } = project;
      const { runId, itemId, logicalTurn, fence } = await startRun(project, "lost");
      await recordTurnUsage(context, {
        runId,
        generation: fence.generation,
        turn: logicalTurn.logicalTurnSeq,
        newInputTokens: 10,
        cachedInputTokens: 5,
        outputTokens: 3,
      });
      await asOwner("update public.items_projection set status='failed'");
      await asOwner(
        `insert into public.stage_turns values
        ($1,$2,'traversal-lost','agent',1,false,$3,now(),'claim',now(),case when $3 then null else now() end)`,
        [projectId, itemId, active],
      );
      await asOwner("update public.run_fences set run_state=$1", [
        JSON.stringify({ runId, tag: "failed", reason: "recovery_exhausted" }),
      ]);
      const state = () => readRunState(context, runId);
      const usage = () => readTogether(context, (read) => read.itemAttemptUsage(itemId));
      const before = await state();
      expect(before?.turn).toStrictEqual({ logicalTurn, fence });
      const counts = await usage();
      const inspected: string[] = [];
      await recoverStageTurns(context, {
        inspect: async ({ kind }) => {
          inspected.push(kind);
          return { state: "closed", runs: [] };
        },
        canAbandon: async () => true,
        clean: async () => true,
        signal: new AbortController().signal,
        probe: async () => expect.unreachable(),
        report: (line) => expect.unreachable(line),
      });
      expect(inspected).toStrictEqual(active ? ["work_item", "run"] : ["run"]);
      expect<unknown>(await state()).toStrictEqual({ ...before, turn: null });
      expect(await usage()).toStrictEqual(counts);
      expect(await asOwner("select abandon_reason from public.turns")).toStrictEqual([
        { abandon_reason: "stop_or_cancel" },
      ]);
    });

  // Inspection is outside the transaction. An adoption can seal the journal before recovery locks the fence.
  it("a journal sealed during inspection keeps its reservation", async () => {
    const project = await openProject();
    const { context, asOwner } = project;
    const { runId } = await startRun(project, "sealing");
    await asOwner("update public.run_fences set run_state=$1", [JSON.stringify({ runId, tag: "cancelled" })]);
    const before = await readRunState(context, runId);
    const progress = { reported: new Set<string>() };
    const reports: string[] = [];
    let inspected = 0;
    const sweep = () =>
      recoverStageTurns(context, {
        progress,
        inspect: async () => ({ state: "closed", runs: [] }),
        async canAbandon() {
          inspected++;
          await asOwner("update public.turns set sealed_digest=sha256('completion'::bytea)");
          return true;
        },
        signal: new AbortController().signal,
        clean: async () => true,
        probe: async () => expect.unreachable(),
        report: (line) => reports.push(line),
      });
    await sweep();
    await sweep();
    await sweep();
    if (inspected !== 1) expect.unreachable();
    if (reports.length !== 1) expect.unreachable();
    if (!reports[0]?.includes(runId)) expect.unreachable();
    expect(await readRunState(context, runId)).toStrictEqual(before);
  });
});
