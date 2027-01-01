import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId, validateWorkList, validateWorkReason } from "@acharapakha/factory-contracts";
import { readRoundFailure, readRoundRetry, statusSentence } from "@acharapakha/factory-contracts/words";
import * as broker from "@acharapakha/factory-features/broker/api";
import * as db from "@acharapakha/factory-platform-db";
import { JsonWithHeaders } from "../src/bindings/http.ts";
import { workBindings } from "../src/bindings/work.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";

function listBody(answer: unknown) {
  if (!(answer instanceof JsonWithHeaders)) expect.unreachable();
  return answer.body;
}

describe("work retry reads", () => {
  afterEach(() => mock.restore());

  it("reports the scheduled retry in the API reason and list, then shows the item going on", async () => {
    const projectId = "proj-1";
    if (!validateProjectId(projectId)) expect.unreachable();
    const itemId = "item-1";
    const roundRetry = { at: "2099-01-02T05:04:05.000Z", reason: "review_objected" };
    const stage = { stageId: "ship", traversalId: "ship-1", traversalSeq: 4 };
    let item: { status: string; revision: number; endReason: string | null; ciWaitUntil: null } = {
      status: "running",
      revision: 12,
      endReason: null,
      ciWaitUntil: null,
    };
    const roundFailure = {
      reason: roundRetry.reason,
      count: 69,
      firstAt: "2099-01-01T18:03:05.000Z",
      latestAt: "2099-01-02T05:03:05.000Z",
    };
    let traversal: typeof stage & { roundRetry?: typeof roundRetry; roundFailure?: typeof roundFailure } = {
      ...stage,
      roundRetry,
    };
    const work = () => ({
      item,
      traversal,
      movedAt: new Date("2099-01-02T05:03:05.000Z"),
      runs: [],
    });
    const missing = new Set<string>();
    const still = new Map<string, string>();
    let last: object | undefined;
    const reads = {
      work,
      openIntakes: async () => [{ itemId }],
      startedWork: async (_after: unknown, _limit: number, selection: { include: boolean }) =>
        selection.include
          ? [
              {
                itemId,
                ticket: {
                  identifier: "TICKET",
                  objective: { labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] } },
                },
                startedAt: new Date("2099-01-02T05:00:00.000Z"),
                work: work(),
              },
            ]
          : [],
      itemEffects: async () => new Map(),
      waitingForSlot: async () => new Set(),
      missingWorkflows: async () => missing,
      standstills: async () => still,
      repairWaits: async () => new Map(),
      lastReturns: async () => new Map(last ? [[itemId, last]] : []),
    } as unknown as db.Reads;
    spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
    let owns = true;
    spyOn(db, "isOwner").mockImplementation(() => owns);
    const handlers = new Map(workBindings({ resolveScope: async () => ({ ok: true, value: { projectId } }) }, "test"));
    const getReason = handlers.get("GetWorkReason");
    const list = handlers.get("ListWork");
    if (!getReason || !list) expect.unreachable();
    const caller = principal("owner");
    const params = { projectId, id: itemId };
    const reason = await getReason(caller, {}, params);
    if (!validateWorkReason(reason)) expect.unreachable();
    expect(readRoundRetry(reason)).toEqual(roundRetry);
    const page = listBody(await list(caller, {}, params));
    if (!validateWorkList(page)) expect.unreachable();
    expect(page.items[0]?.reason).toEqual(reason);

    traversal = { ...stage, roundRetry, roundFailure };
    const repeated = await getReason(caller, {}, params);
    if (!validateWorkReason(repeated)) expect.unreachable();
    expect(readRoundFailure(repeated)).toEqual({ ...roundFailure, at: roundRetry.at });
    expect(readRoundRetry(repeated)).toEqual(roundRetry);
    const repeatedPage = listBody(await list(caller, {}, params));
    if (!validateWorkList(repeatedPage) || !repeatedPage.items[0]) expect.unreachable();
    const row = repeatedPage.items[0];
    expect(row.reason).toEqual(repeated);
    const sentence = statusSentence(
      { work: row.status, reason: row.reason, progress: row.progress, openApprovals: 0 },
      0,
    );
    expect(sentence.now).toContain(
      `69 consecutive failures. First at ${roundFailure.firstAt}. Latest at ${roundFailure.latestAt}.`,
    );
    expect(sentence.next).toContain(roundRetry.at);

    item.status = "paused";
    traversal = { ...stage, roundFailure };
    const paused = await getReason(caller, {}, params);
    if (!validateWorkReason(paused)) expect.unreachable();
    expect(readRoundFailure(paused)).toEqual(roundFailure);
    expect(readRoundRetry(paused)).toBeUndefined();

    traversal = { ...stage, roundFailure: { ...roundFailure, reason: "change_unscannable:decode-depth:private" } };
    const filtered = await getReason(caller, {}, params);
    if (!validateWorkReason(filtered)) expect.unreachable();
    expect(readRoundFailure(filtered)?.reason).toBe("change_unscannable:decode-depth");

    item.status = "running";
    traversal = { stageId: stage.stageId, traversalId: "ship-2", traversalSeq: 5, roundFailure };
    const trying = await getReason(caller, {}, params);
    if (!validateWorkReason(trying)) expect.unreachable();
    expect(readRoundFailure(trying)).toEqual(roundFailure);
    expect(readRoundRetry(trying)).toBeUndefined();
    const tryingPage = listBody(await list(caller, {}, params));
    if (!validateWorkList(tryingPage)) expect.unreachable();
    expect(tryingPage.items[0]?.reason).toEqual(trying);

    traversal = { ...stage, traversalSeq: 6 };
    expect(await getReason(caller, {}, params)).toEqual({ projectId, itemId });

    const data = await mkdtemp(join(tmpdir(), "work-retry-"));
    try {
      await chmod(data, 0o700);
      const folder = join(data, "plans", projectId);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(
        join(folder, `${itemId}.json`),
        JSON.stringify({
          state: "stopped",
          publication: { total: 2, review: { state: "passed", digest: "a".repeat(64) }, wait: { action: "search" } },
        }),
        { mode: 0o600 },
      );
      const withHost = new Map(
        workBindings({ resolveScope: async () => ({ ok: true, value: { projectId } }) }, "test", undefined, {
          data,
          ownsInstance: async () => true,
        }),
      );
      const progress = withHost.get("GetWorkProgress");
      if (!progress) expect.unreachable();
      const progressAlone = handlers.get("GetWorkProgress");
      if (!progressAlone) expect.unreachable();
      still.set(itemId, "lost");
      const waitsFor = { kind: "standstill", reason: "lost" };
      expect(await progressAlone(caller, {}, params)).toMatchObject({ waitsFor });
      expect(listBody(await list(caller, {}, params))).toMatchObject({ items: [{ progress: { waitsFor } }] });
      expect(await progress(caller, {}, params)).toMatchObject({ waitsFor });
      still.clear();
      for (const kind of ["plan_publication", "workflow_missing"]) {
        if (kind === "workflow_missing") missing.add(itemId);
        expect(await progress(caller, {}, params)).toMatchObject({ waitsFor: { kind } });
        for (const operation of ["ListWork", "ListWorkWithTicketUrls"]) {
          const listWithHost = withHost.get(operation);
          if (!listWithHost) expect.unreachable();
          expect(listBody(await listWithHost(caller, {}, params))).toMatchObject({
            items: [{ progress: { waitsFor: { kind } } }],
          });
        }
      }
    } finally {
      await rm(data, { force: true, recursive: true });
    }

    const code = async (row: object) => {
      last = { itemId, body: {}, reason: null, operation: null, ...row };
      const answer = await getReason(caller, {}, params);
      if (!validateWorkReason(answer)) expect.unreachable();
      return answer.endReason;
    };
    expect(await code({ kind: "automatic_return" })).toBe("returned:unnamed_check");
    expect(await code({ kind: "automatic_return", body: { number: 2 } })).toBe("returned:repair-2-unnamed_check");
    expect(listBody(await list(caller, {}, params))).toMatchObject({
      items: [{ status: { stage: { stageId: "ship" } }, reason: { endReason: "returned:repair-2-unnamed_check" } }],
    });
    expect(await code({ kind: "automatic_return", body: { number: "2" } })).toBe("returned:unnamed_check");
    expect(await code({ kind: "review_return", body: { objections: ["weaker_test", 1] } })).toBe(
      "returned:review:weaker_test",
    );
    // A return stored before the objections were kept.
    expect(await code({ kind: "review_return" })).toBe("returned:review");
    expect(await code({ kind: "sent_back", body: { via: "checker" } })).toBe("returned:program:checker");
    expect(await code({ kind: "round", reason: "base_clash:a.ts" })).toBe("returned:round:base_clash");
    expect(await code({ kind: "unknown" })).toBe("returned:unknown");
    expect(await code({ kind: "sent_back" })).toBe("returned:person");
    traversal = { ...stage, roundRetry: { ...roundRetry, reason: "sent_back" } };
    expect(readRoundRetry({ endReason: (await code({ kind: "sent_back" })) ?? "" })?.reason).toBe("returned:person");
    traversal = { ...stage, roundRetry: { ...roundRetry, reason: "review_objection" } };
    const objection = await code({ kind: "review_return", body: { objections: ["weaker_test"] } });
    expect(readRoundRetry({ endReason: objection ?? "" })?.reason).toBe("returned:review:weaker_test");
    for (const cause of ["base_clash", "ci_failed"]) {
      traversal = { ...stage, roundRetry: { ...roundRetry, reason: `${cause}:private` } };
      const waiting = await code({ kind: "round", reason: cause });
      expect(readRoundRetry({ endReason: waiting ?? "" })?.reason).toBe(`returned:round:${cause}`);
    }

    // The round before was refused, too, but only the stored reason says why the item stands still.
    item = { ...item, status: "paused", endReason: "task_text_unsafe" };
    expect(await code({ kind: "round", reason: "task_text_unsafe" })).toBe("task_text_unsafe");
    item = { ...item, endReason: "preparation_failed:image_missing" };
    expect(await code({ kind: "review_return" })).toBe("preparation_failed:image_missing");
    item = { ...item, status: "running", endReason: null };

    // The code host chose the check's name, so a member and a chat only get one that is public and passed the scan.
    traversal = { ...stage, traversalSeq: 6 };
    last = {
      itemId,
      kind: "automatic_return",
      body: { dispatchAttemptId: "try-1", number: 2 },
      reason: null,
      operation: {},
    };
    const check = { inQueue: true, names: ["unit"], hostNames: ["unit", "private lint"] };
    const failed = spyOn(broker, "readFailedCheck");
    const owner = principal("owner");
    const member = principal("member");
    const chat = chatOf(owner);
    const scanned: unknown[] = [];
    const scan = (passes: boolean) => async (value: unknown) => {
      scanned.push(value);
      return passes;
    };
    const unnamed = "returned:repair-2-queue_check";
    for (const [who, isPublic, clean, said] of [
      [member, false, scan(true), unnamed],
      [chat, false, scan(true), unnamed],
      [member, true, scan(false), unnamed],
      [chat, true, scan(false), unnamed],
      [member, true, undefined, unnamed],
      [member, true, scan(true), `${unnamed}:unit`],
      [owner, false, scan(false), unnamed],
      [owner, false, scan(true), `${unnamed}:unit`],
    ] as const) {
      owns = who !== member;
      failed.mockReturnValue({ ...check, isPublic });
      const one = await getReason(who, {}, params, undefined, undefined, clean);
      if (!validateWorkReason(one)) expect.unreachable();
      expect(one.endReason).toBe(said);
      for (const operation of ["ListWork", "ListWorkWithTicketUrls"]) {
        const rows = await handlers.get(operation)?.(who, {}, params, undefined, undefined, clean);
        expect(listBody(rows)).toMatchObject({ items: [{ reason: { endReason: said } }] });
      }
    }
    expect(failed).toHaveBeenLastCalledWith({}, "try-1");
    expect(scanned[0]).toEqual([check.names, check.hostNames]);

    missing.delete(itemId);
    still.delete(itemId);
    const returnFailure = { ...roundFailure, reason: "sent_back", count: 1 };
    const namedReturn = `${unnamed}:unit`;
    owns = true;
    failed.mockReturnValue({ ...check, isPublic: false });
    for (const waiting of [false, true]) {
      traversal = {
        ...stage,
        roundFailure: returnFailure,
        ...(waiting && { roundRetry: { ...roundRetry, reason: returnFailure.reason } }),
      };
      const detail = await getReason(owner, {}, params, undefined, undefined, scan(true));
      if (!validateWorkReason(detail)) expect.unreachable();
      expect(readRoundFailure(detail)).toEqual({
        ...returnFailure,
        reason: namedReturn,
        ...(waiting && { at: roundRetry.at }),
      });
      const page = listBody(await list(owner, {}, params, undefined, undefined, scan(true)));
      if (!validateWorkList(page) || !page.items[0]) expect.unreachable();
      const { status, reason, progress } = page.items[0];
      expect(reason).toEqual(detail);
      const sentence = statusSentence({ work: status, reason, progress, openApprovals: 0 }, 0);
      expect(sentence.now).toContain("a check failed there: unit.");
      expect(sentence.now).toContain("1 consecutive failure.");
      expect(sentence.now).not.toContain("more often");
      owns = false;
      const restricted = await getReason(member, {}, params, undefined, undefined, scan(true));
      if (!validateWorkReason(restricted)) expect.unreachable();
      expect(readRoundFailure(restricted)?.reason).toBe(unnamed);
      owns = true;
    }

    failed.mockRestore();
    last = undefined;
    traversal = { ...stage, roundFailure: returnFailure };
    const withoutReturn = listBody(await list(owner, {}, params));
    if (!validateWorkList(withoutReturn) || !withoutReturn.items[0]) expect.unreachable();
    const fallback = withoutReturn.items[0];
    const fallbackSentence = statusSentence(
      { work: fallback.status, reason: fallback.reason, progress: fallback.progress, openApprovals: 0 },
      0,
    );
    expect(fallbackSentence.now).toContain("The change was sent back");
    expect(fallbackSentence.now).not.toContain("more often");

    traversal = { ...stage, roundFailure: { ...roundFailure, reason: "review_objection" } };
    const reviewed = await code({ kind: "review_return", body: { objections: ["weaker_test"] } });
    expect(readRoundFailure({ endReason: reviewed ?? "" })?.reason).toBe("returned:review:weaker_test");

    traversal = { ...stage };
    const scanReason = "change_unscannable:decode-depth-exceeded";
    last = { itemId, kind: "round", body: {}, reason: `${scanReason}:src~file.ts`, operation: null };
    expect(await getReason(owner, {}, params, undefined, undefined, scan(true))).toMatchObject({
      endReason: `returned:round:${scanReason}:src~file.ts`,
    });
    owns = false;
    expect(await getReason(member, {}, params, undefined, undefined, scan(true))).toMatchObject({
      endReason: `returned:round:${scanReason}`,
    });
    owns = true;
    item = { ...item, status: "paused", endReason: `${scanReason}:src~other.ts` };
    expect(await getReason(owner, {}, params, undefined, undefined, scan(true))).toMatchObject({
      endReason: `${scanReason}:src~other.ts`,
    });
  });
});
