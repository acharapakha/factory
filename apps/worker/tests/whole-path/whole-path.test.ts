// The item and run workflows together, from intake to a merged change, on the activities of table.ts.

import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ChangeSummary,
  type LaunchContent,
  type ProjectId,
  type ReviewAnswer,
  type ReviewReturn,
  validateAssignmentId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { CONVERSATION_REPORTS } from "@acharapakha/factory-contracts/words";
import { buildWorkItemStart, whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import { selectProfile } from "@acharapakha/factory-features/scheduling/activities";
import {
  completedRounds,
  conversationParts,
  type LaunchBinding,
  type SessionHostOptions,
  WORKSPACE_TOOL_NAMES,
} from "@acharapakha/factory-features/session/activities/host";
import { type ShipStore, shipActivities } from "@acharapakha/factory-features/ship/activities";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { LastReview, Reads } from "@acharapakha/factory-platform-db";
import * as db from "@acharapakha/factory-platform-db";
import { aRelease } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/workflow";
import { stringify } from "yaml";
import { shipping, writesIn } from "../../src/bindings/shipping.ts";
import {
  attempt as fixtureAttempt,
  change as fixtureChange,
  item as fixtureItem,
  read as fixtureRead,
  secondWriterTurn,
  options as shippingFixture,
  stored as storedIntake,
  twoWriterKind,
} from "../shipping-fixture.ts";
import { startFromTicket, ticketSource } from "./intake-start.ts";
import { assessStage, mergeOf, planShip, readRound, recordTransition, takeTurn } from "./item-stand-ins.ts";
import { checked, Lab, shippedType, type Ticket } from "./lab.ts";
import * as run from "./run-stand-ins.ts";
import { type Line, standIn, TABLE } from "./table.ts";
import { commit } from "./world.ts";

/** Nothing was refused on the way, and the run gave everything back. */
function clean({ world }: Ticket): void {
  expect(world.problems).toStrictEqual([]);
  expect(world.leftovers()).toStrictEqual([]);
}

function nothingShipped({ world }: Ticket): void {
  expect(world.count("effect.dispatch.v1")).toBe(0);
  expect(world.codeHost).toStrictEqual({ main: commit("0"), branch: null, pullRequest: "none" });
}

describe("the whole path", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.open();
  });
  afterEach(() => lab.close());

  // Why: this is the product. The commit the run made, and no other, is merged once, after the owner approved it.
  it("a ticket goes from its start to a merged change", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      await ticket.start();
      const approval = await ticket.asked();
      nothingShipped(ticket);
      await ticket.resolve(approval, "approved");
      const { item, lastEscalation } = await ticket.end();
      expect([item.tag, lastEscalation]).toStrictEqual(["closed", null]);
      expect(world.codeHost).toStrictEqual({ main: mergeOf(commit("a")), branch: commit("a"), pullRequest: "merged" });
      // Three steps, and one more ask for the merge: CI was not finished at the first.
      expect(world.count("effect.dispatch.v1")).toBe(4);
      expect(world.count("gate.verifyMain.v1")).toBe(1);
      expect(world.count("session.runTurn.v1")).toBe(1);
      // The control worker accepts a real child of this item in the project namespace.
      expect(world.intervals.map((i) => i.kind)).toStrictEqual(["slot", "preparation", "slot", "run_turn"]);
      expect(world.intervals.at(-1)).toMatchObject({
        itemId: ticket.itemId,
        fence: world.turns[0]?.fence,
        logicalTurnSeq: world.turns[0]?.turn.logicalTurnSeq,
      });
      clean(ticket);
    });
  });

  it("reviews the same stored commit after the owner accepts a review gap", async () => {
    const askId = "accept-gap";
    let answered = false;
    const changes = [
      standIn("session.runTurn.v1", (world) => async (input) => {
        const done = await run.runTurn(world)(input);
        if (done.variant !== "completed" || world.runs.size === 1) return done;
        const row = world.turn(input.logicalTurn);
        const { head, ...journal } = row.journal ?? expect.unreachable();
        if (world.runs.size === 3 && answered) {
          expect(head).toBe(commit("a"));
          return done; // The host seals the writer's earlier head again.
        }
        row.journal = journal;
        const { wipCommit: _, ...withoutCommit } = done;
        if (world.runs.size === 3) return { ...withoutCommit, stopReason: "waiting", turnOutcome: "waiting_for" };
        row.review = world.runs.size === 2 ? "ask_owner" : "approve";
        return withoutCommit;
      }),
      standIn("session.readTurn.v1", (world) => async (input) => {
        const read = await run.readTurn(world)(input);
        if (world.runs.size !== 3 || answered) return read;
        const { resultRef: _, ...waiting } = read;
        return { ...waiting, askIds: [askId], turnOutcome: "waiting_for" };
      }),
      standIn("messaging.resolveWait.v1", () => async ({ questionMessageId }) => {
        expect(questionMessageId).toBe(askId);
        answered = true;
        return { variant: "answered", askId, answerMessageId: "defer-the-missing-export" };
      }),
      standIn("gate.returnReview.v1", (world) => async ({ itemId }) => {
        if (world.answered(itemId) === "ask_owner") return { variant: "returned", ref: "missing-export", number: 1 };
        expect(answered).toBe(true);
        expect(world.answered(itemId)).toBe("approve");
        expect(world.head(itemId)).toBe(commit("a"));
        return { variant: "not_needed" };
      }),
    ];
    const table = [...TABLE.filter((line) => !changes.some(({ name }) => name === line.name)), ...changes];
    await lab.ticket(
      table,
      async (ticket) => {
        await ticket.start();
        await ticket.resolve(await ticket.asked(), "approved");
        const end = await ticket.end();
        expect(end.item.tag).toBe("closed");
        expect(end.edgeCounters).toMatchObject({ impl_passed: 2, review_passed: 2, ship_sent_back: 1 });
        expect(ticket.world.runs.size).toBe(4);
        expect(ticket.world.count("session.runTurn.v1")).toBe(5);
        expect(ticket.world.codeHost.main).toBe(mergeOf(commit("a")));
        clean(ticket);
      },
      async (projectId) => {
        const start = await startFromTicket(projectId);
        const [writer] = start.stagePlans.implement?.tasks ?? [];
        if (!writer) expect.unreachable();
        return {
          ...start,
          workDefinition: shippedType("ticket-with-review"),
          stagePlans: {
            ...start.stagePlans,
            review: { gates: [], tasks: [{ ...writer, taskId: checked("review", validateAssignmentId) }] },
          },
        };
      },
    );
  });

  describe("instructions reported by review", () => {
    const ordinary: ReviewAnswer["reasons"][number] = {
      code: "not_the_ticket",
      text: "Blank input still throws instead of returning an empty value.",
      paths: ["src/a.ts"],
    };
    const noteText = "Tells reviewers which files to inspect.";

    async function runWithReviewNote(
      note: ReviewAnswer["reasons"][number],
      check: (ticket: Ticket, recordedFindings: string[], reviewAnswers: Map<string, ReviewAnswer>) => Promise<void>,
    ) {
      const recordedFindings: string[] = [];
      const priorReturns = new Map<string, ReviewReturn>();
      const reviewAnswers = new Map<string, ReviewAnswer>();
      const unexpected = async () => expect.unreachable("unexpected ship call");
      const changes: Line[] = [
        standIn("session.runTurn.v1", (world) => async (input) => {
          const done = await run.runTurn(world)(input);
          if (done.variant !== "completed") return done;
          const turnNumber = world.runs.size;
          const row = world.turn(input.logicalTurn);
          if (turnNumber === 1) return done;
          if (turnNumber === 3) {
            const { journal } = row;
            if (!journal) expect.unreachable();
            row.journal = { ...journal, head: commit("b") };
            return { ...done, wipCommit: commit("b") };
          }
          const { head: _, ...withoutHead } = row.journal ?? expect.unreachable();
          row.journal = withoutHead;
          const { wipCommit: __, ...withoutCommit } = done;
          const work = world.known(world.runs.get(input.fence.runId)?.work, "review work");
          const currentHead = world.known(world.head(work.itemId), "writer head");
          const firstReview = turnNumber === 2;
          const answer: ReviewAnswer = {
            schemaVersion: 1,
            headRevision: currentHead,
            diffDigest: digest(currentHead),
            answer: firstReview ? "ask_owner" : "approve",
            summary: firstReview ? "Objections found." : "All objections settled.",
            reasons: firstReview ? [ordinary, note] : [],
            lookedAt: ["src/a.ts"],
          };
          row.review = answer.answer;
          reviewAnswers.set(work.itemId, answer);
          return withoutCommit;
        }),
        standIn(
          "gate.returnReview.v1",
          (world) =>
            shipActivities({} as ShipStore, { liveFacts: unexpected }, undefined, {
              prior: async ({ approvalId }) => priorReturns.get(approvalId) ?? null,
              decline: async ({ approvalId }) => {
                const declined: ReviewReturn = { variant: "not_needed" };
                priorReturns.set(approvalId, declined);
                return declined;
              },
              prepare: async ({ itemId, approvalId }) => {
                const currentHead = world.known(world.head(itemId), "writer head");
                const answer = reviewAnswers.get(itemId);
                if (!answer) return null;
                return {
                  headRevision: currentHead,
                  diffDigest: digest(currentHead),
                  answer,
                  async record(finding) {
                    expect(world.approvals.size).toBe(0);
                    nothingShipped({ world } as Ticket);
                    recordedFindings.push(finding);
                    const returned: ReviewReturn = {
                      variant: "returned",
                      ref: `finding-${recordedFindings.length}`,
                      number: recordedFindings.length,
                    };
                    priorReturns.set(approvalId, returned);
                    return returned;
                  },
                };
              },
            })["gate.returnReview.v1"],
        ),
      ];
      const table = [...TABLE.filter((line) => !changes.some(({ name }) => name === line.name)), ...changes];
      await lab.ticket(
        table,
        (ticket) => check(ticket, recordedFindings, reviewAnswers),
        async (projectId) => {
          const start = await startFromTicket(projectId);
          const [writer] = start.stagePlans.implement?.tasks ?? [];
          if (!writer) expect.unreachable();
          return {
            ...start,
            workDefinition: shippedType("ticket-with-review"),
            stagePlans: {
              ...start.stagePlans,
              review: { gates: [], tasks: [{ ...writer, taskId: checked("review", validateAssignmentId) }] },
            },
          };
        },
      );
    }

    it("sends the change back with all objections without asking anybody when the note is about a commit message", async () => {
      const commitNote: ReviewAnswer["reasons"][number] = {
        code: "instructions_in_data",
        place: "commit_message",
        text: noteText,
        paths: [],
      };
      await runWithReviewNote(commitNote, async (ticket, recordedFindings) => {
        await ticket.start();
        const approval = await ticket.asked();
        expect(recordedFindings).toHaveLength(1);
        expect(JSON.parse(recordedFindings[0] ?? "")).toStrictEqual({
          summary: "Objections found.",
          reasons: [ordinary, commitNote],
          omittedReasons: 0,
        });
        expect(ticket.world.approvals.size).toBe(1);
        expect(approval.scope.steps[0]?.artifactRevision).toBe(commit("b"));
        nothingShipped(ticket);
        await ticket.resolve(approval, "approved");
        const end = await ticket.end();
        expect(end.item.tag).toBe("closed");
        expect(end.edgeCounters).toMatchObject({ impl_passed: 2, review_passed: 2, ship_sent_back: 1 });
        expect(ticket.world.codeHost.main).toBe(mergeOf(commit("b")));
        clean(ticket);
      });
    });

    it.each([
      [
        "a file",
        { code: "instructions_in_data" as const, place: "file" as const, text: noteText, paths: ["src/a.ts"] },
      ],
      ["an unspecified place", { code: "instructions_in_data" as const, text: noteText, paths: [] }],
    ])("asks the owner without sending back when the same note is about %s", async (_label, fileNote) => {
      await runWithReviewNote(fileNote, async (ticket, recordedFindings) => {
        await ticket.start();
        const approval = await ticket.asked();
        expect(recordedFindings).toStrictEqual([]);
        expect(approval.scope.steps[0]?.artifactRevision).toBe(commit("a"));
        nothingShipped(ticket);
        await ticket.resolve(approval, "denied");
        const end = await ticket.end();
        expect(end.edgeCounters.ship_sent_back).toBeUndefined();
        expect(ticket.world.runs.size).toBe(2);
        nothingShipped(ticket);
        clean(ticket);
      });
    });
  });

  it("a stage turn is refused for an unknown traversal or one the item has left", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world, itemId } = ticket;
      await ticket.start();
      const approval = await ticket.asked();
      const [old] = world.traversals.keys();
      if (!old) expect.unreachable();
      const claim = (traversalId: string) =>
        takeTurn(world)({ projectId: world.projectId, itemId, traversalId, claimId: "one" });
      await expect(claim("unknown")).rejects.toThrow(/traversal/);
      await expect(claim(old)).rejects.toThrow(/traversal/);
      await ticket.resolve(approval, "denied");
      await ticket.end();
    });
  });

  // Why: the start that intake builds from a ticket, for the shipped work type, must be one the item workflow takes.
  it("the start built from a ticket goes to a merged change", async () => {
    await lab.ticket(
      TABLE,
      async (ticket) => {
        await ticket.start();
        await ticket.resolve(await ticket.asked(), "approved");
        const { item, lastEscalation } = await ticket.end();
        expect([item.tag, lastEscalation]).toStrictEqual(["closed", null]);
        expect(ticket.world.codeHost.main).toBe(mergeOf(commit("a")));
        clean(ticket);
      },
      startFromTicket,
    );
  });

  // The next writer must see the same work with a fresh token and no overlap or extra approval.
  it("a ticket switches providers before asking once and shipping the replacement's commit", async () => {
    const chain = [run.PROFILE, "second"];
    const profiles = chain.map((profileId, i) => ({
      variant: "ready" as const,
      profileId,
      provider: i ? "codex" : "claude",
      providerAccountRef: i ? "second" : "account-1",
      pollQuota: false,
      adapterVersion: "1",
      cliVersion: "1",
      cliDigest: digest("cli"),
      configDigest: digest(profileId),
    }));
    const providers: string[] = [];
    const changes = [
      standIn("session.workerStatus.v1", () => async (input) => ({ ...input, profiles })),
      standIn("scheduling.chooseProfile.v1", (world) => async (input) => {
        const first = await run.chooseProfile(world)(input);
        if (input.role !== "lead" || first.variant !== "selected") return world.refuse("expected a role choice");
        if (!world.turns.length) return first;
        const prior = world.runs.get(world.turns[0]?.fence.runId ?? "");
        if (!prior?.stopped || world.slot || [...world.sessions.values()].some((s) => s.open))
          return world.refuse("the first writer still holds the work");
        return { ...first, provider: "codex", profileId: "second", providerAccountRef: "second" };
      }),
      standIn("scheduling.admit.v1", (world) => async (input) => {
        const profile = world.known(chain[world.turns.length], "the selected profile");
        return run.admitProfile(world, profile)(input);
      }),
      standIn("session.recordAssembly.v1", (world) => async (input) => {
        providers.push(input.provider);
        return run.recordAssembly(world)(input);
      }),
      standIn("session.runTurn.v1", (world) => async (input) => {
        const { logicalTurn, fence } = input;
        if (logicalTurn.logicalTurnSeq === 1)
          return { variant: "limit_hit", kind: "quota", logicalTurn, fence, wipCommit: commit("b") };
        if (!input.possiblySeen) return world.refuse("lost the disclosure warning");
        return run.runTurn(world)(input);
      }),
    ];
    const table = TABLE.map((line) => changes.find((change) => change.name === line.name) ?? line);
    await lab.ticket(
      table,
      async (ticket) => {
        const { world } = ticket;
        await ticket.start();
        const approval = await ticket.asked();
        nothingShipped(ticket);
        expect(providers).toStrictEqual(["claude", "codex"]);
        expect(world.turns.map((t) => t.state)).toStrictEqual(["abandoned", "committed"]);
        if (new Set([...world.sessions.values()].map((s) => s.tokenHash)).size !== 2) expect.unreachable();
        await ticket.resolve(approval, "approved");
        if ((await ticket.end()).item.tag !== "closed") expect.unreachable();
        expect([world.runs.size, world.approvals.size, world.count("effect.dispatch.v1")]).toStrictEqual([2, 1, 4]);
        expect(world.codeHost.main).toBe(mergeOf(commit("a")));
        clean(ticket);
      },
      async (projectId) => {
        const profile = { model: "test", effort: "high", modelClass: "coding" };
        const source = await ticketSource(projectId, {
          bindings: { lead: { chain } },
          profiles: { [run.PROFILE]: { ...profile, provider: "claude" }, second: { ...profile, provider: "codex" } },
        });
        const start = source.build(1);
        if (!start.ok) expect.unreachable();
        return start.value;
      },
    );
  });

  for (const state of ["denied", "expired"] as const) {
    it(`an approval that is ${state} ships nothing`, async () => {
      await lab.ticket(TABLE, async (ticket) => {
        await ticket.start();
        const first = await ticket.asked();
        await ticket.resolve(first, state);
        if (state === "expired") {
          const next = await ticket.asked();
          expect(next.scope.approvalId).not.toBe(first.scope.approvalId);
          await ticket.resolve(next, "denied");
        }
        expect((await ticket.end()).item.tag).toBe("cancelled");
        nothingShipped(ticket);
        clean(ticket);
      });
    });
  }

  // Why: a lost host must cost one attempt, not the ticket, and the work of the new attempt is what gets merged.
  it("a turn lost with its host is done again by a new attempt", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      world.losses = 1;
      await ticket.start();
      await ticket.resolve(await ticket.asked(), "approved");
      const { item } = await ticket.end();
      if (item.tag !== "closed") expect.unreachable();
      expect(world.codeHost.main).toBe(mergeOf(commit("a")));
      expect([world.count("session.runTurn.v1"), world.runs.size]).toStrictEqual([2, 1]);
      // No session is resumed: the lost turn is given up and its work is done under a new number.
      expect<unknown>(world.turns.map(({ turn, state }) => [turn.logicalTurnSeq, state])).toStrictEqual([
        [1, "abandoned"],
        [2, "committed"],
      ]);
      clean(ticket);
    });
  });

  // Why: a stop ends the agent's work, and only a person can end the wait that follows. Letting the run go on is the one
  // way that keeps the ticket. The files of the stopped session are gone, so no agent may go on in that session.
  it("a stopped run waits, and a resume starts its step again in a new session", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      world.hold = Promise.withResolvers();
      await ticket.start();
      const { fence } = await world.turnBegun.next();
      const { runId } = fence;
      expect(await ticket.command("resume", runId), "nothing is stopped yet").toBe("invalid_request");
      expect(await ticket.command("stop", runId)).toBe(null);
      await ticket.runIs("stopped");
      // The test server can't take the end of a turn and the wish to cancel it at once.
      world.hold.resolve();
      expect(world.count("session.runTurn.v1")).toBe(1);
      expect(await ticket.command("stop", runId), "a second stop changes nothing").toBe(null);
      expect(await ticket.command("resume", runId)).toBe(null);
      expect(await ticket.command("resume", runId), "it goes on already").toBe("invalid_request");
      await ticket.resolve(await ticket.asked(), "approved");
      const { item } = await ticket.end();
      if (item.tag !== "closed") expect.unreachable();
      expect(world.turns.map(({ state }) => state)).toStrictEqual(["abandoned", "committed"]);
      expect([world.runs.size, world.opened.length, new Set(world.opened).size]).toStrictEqual([1, 2, 2]);
      clean(ticket);
    });
  });

  for (const reason of ["task_failed_after_retries", "run_needs_another_provider"] as const) {
    it(`${reason} starts another round on the same ticket`, async () => {
      const recover = standIn("pipeline.readRound.v1", (world) => async (input) => {
        world.losses = 0;
        world.providerGone = false;
        return readRound(world)(input);
      });
      await lab.ticket(
        TABLE.map((line) => (line.name === recover.name ? recover : line)),
        async (ticket) => {
          const { world } = ticket;
          world.losses = Number.POSITIVE_INFINITY;
          world.providerGone = reason === "run_needs_another_provider";
          await ticket.start();
          const approval = await ticket.asked();
          nothingShipped(ticket);
          expect(world.count("pipeline.readRound.v1")).toBe(1);
          expect(await world.roundStarted.next()).toBe(reason);
          await ticket.resolve(approval, "approved");
          expect((await ticket.end()).item.tag).toBe("closed");
          clean(ticket);
        },
      );
    });
  }

  // Why: the same text is refused again every time. Trying it for ever costs slots and tells the owner nothing.
  for (const [reason, activity, code, ...details] of [
    ["task_text_unsafe", "messaging.bindBatch.v1", "invalid_request", "unsafe"],
    ["task_text_unsafe", "messaging.present.v1", "access_denied", "unsafe"],
    ["task_text_unusable", "messaging.bindBatch.v1", "invalid_request"],
  ] as const) {
    it(`${reason} from ${activity} gets one new attempt, then the ticket stands still until a resume`, async () => {
      let refuses = true;
      let refused = 0;
      const usual = TABLE.find(({ name }) => name === activity) ?? expect.unreachable();
      const refusing: Line = {
        name: activity,
        bind: (world) => {
          const { run: bound } = usual.bind(world);
          const apply = async (target: typeof bound, self: unknown, input: unknown[]): Promise<unknown> => {
            if (!refuses) return Reflect.apply(target, self, input);
            if (++refused > 5) stands.reject(new Error("The refused task is tried for ever"));
            throw ApplicationFailure.nonRetryable("Refused words", code, ...details);
          };
          return { name: activity, run: new Proxy(bound, { apply }) };
        },
      };
      let stands = Promise.withResolvers<{ reasonRef?: string; commandKey?: string }>();
      const record = standIn("pipeline.recordTransition.v1", (world) => async (input) => {
        const receipt = await recordTransition(world)(input);
        if (input.toState === "paused") stands.resolve(input);
        return receipt;
      });
      await lab.ticket(
        TABLE.map((line) => (line.name === activity ? refusing : line.name === record.name ? record : line)),
        async (ticket) => {
          const { world } = ticket;
          await ticket.start();
          const standstill = await ticket.skipping(stands.promise);
          expect(standstill.reasonRef).toBe(reason);
          expect(standstill.commandKey).toBeUndefined();
          expect(await world.roundStarted.next()).toBe(reason);
          await ticket.delay(24 * 60 * 60_000);
          expect(world.runs.size).toBe(2);
          expect(world.count("session.runTurn.v1")).toBe(0);
          expect(world.count("intake.refreshTicket.v1")).toBe(1);

          // A resume puts the task together once more. The data hasn't changed, so the ticket stands still at once.
          stands = Promise.withResolvers();
          expect(await ticket.command("resume")).toBe(null);
          expect((await ticket.skipping(stands.promise)).reasonRef).toBe(reason);
          expect(world.runs.size).toBe(3);

          refuses = false;
          expect(await ticket.command("resume")).toBe(null);
          await ticket.resolve(await ticket.asked(), "approved");
          expect((await ticket.end()).item.tag).toBe("closed");
          expect(world.runs.size).toBe(4);
          expect(world.count("intake.refreshTicket.v1")).toBe(3);
          clean(ticket);
        },
      );
    });
  }

  // Why: a restart between two tries said nothing about the text, but it gave the refused task its tries anew.
  for (const failure of ["refused by its host", "without a host"])
    it(`a preparation ${failure} between two refusals of a task doesn't reset their count`, async () => {
      const refuse = standIn("messaging.bindBatch.v1", () => async () => {
        throw ApplicationFailure.nonRetryable("Refused words", "invalid_request", "unsafe");
      });
      let preparations = 0;
      const provision = standIn("session.provision.v1", (world) => async (input) => {
        if (++preparations !== 2) return run.provision(world)(input);
        if (failure === "without a host") throw ApplicationFailure.nonRetryable("away", "unavailable");
        return {
          variant: "provision_failed",
          failingCheck: "network_failed",
          step: "network",
          problem: {
            type: "urn:factory:problem:invalid_request",
            title: "Refused",
            status: 400,
            code: "invalid_request",
            retryable: false,
            correlationId: "refused",
          },
        };
      });
      const stands = Promise.withResolvers<{ reasonRef?: string }>();
      const record = standIn("pipeline.recordTransition.v1", (world) => async (input) => {
        const receipt = await recordTransition(world)(input);
        if (input.toState === "paused") stands.resolve(input);
        return receipt;
      });
      const lines = [refuse, provision, record];
      await lab.ticket(
        TABLE.map((line) => lines.find(({ name }) => name === line.name) ?? line),
        async (ticket) => {
          await ticket.start();
          expect((await ticket.skipping(stands.promise)).reasonRef).toBe("task_text_unsafe");
          expect(await ticket.world.roundStarted.next()).toBe("task_text_unsafe");
          expect(await ticket.world.roundStarted.next()).toBe(
            failure === "without a host" ? "preparation_failed" : "preparation_failed:network_failed:network",
          );
          expect(preparations).toBe(3);
        },
      );
    });

  // Why: an update doesn't wait for a ticket between two tries, so the next try has to outlive the restart.
  it("a ticket that waits for its next try goes on after the workers restart", async () => {
    let checks = 0;
    const refuse = standIn(
      "pipeline.assessStage.v1",
      (world) => async (input) =>
        ++checks > 2
          ? assessStage(world)(input)
          : { variant: "finding", kind: "rejected", reasonRef: "host_unreadable", findingId: input.requestId },
    );
    const waits = Promise.withResolvers<void>();
    const record = standIn("pipeline.recordTransition.v1", (world) => async (input) => {
      const receipt = await recordTransition(world)(input);
      if (input.roundRetry) waits.resolve();
      return receipt;
    });
    await lab.ticket(
      TABLE.map((line) => [refuse, record].find(({ name }) => name === line.name) ?? line),
      async (ticket) => {
        await ticket.start();
        await waits.promise;
        expect(checks).toBe(2);
        await lab.stopWorkers();
        await lab.startWorkers();
        await ticket.resolve(await ticket.skipping(ticket.asked()), "approved");
        expect((await ticket.end()).item.tag).toBe("closed");
        expect(checks).toBeGreaterThan(2);
        clean(ticket);
      },
    );
  });

  // Why: a run waits for an answer to a due check-in before it goes on. Nobody looks at one yet, so the item has to let
  // the run go on, or both wait for ever.
  it("a run with a check-in due is let go on and finishes", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      world.checkIns = 1;
      await ticket.start();
      await ticket.committed();
      await ticket.mail();
      await ticket.resolve(await ticket.asked(), "approved");
      const { item } = await ticket.end();
      if (item.tag !== "closed") expect.unreachable();
      expect(world.count("session.runTurn.v1")).toBe(2);
      clean(ticket);
    });
  });

  // Why: two starts of one ticket must not become two runs, two approvals or two merges.
  it("a second start of a running ticket joins the first", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      const first = await ticket.start();
      const approval = await ticket.asked();
      const second = await ticket.start();
      expect(second).toStrictEqual(first);
      await ticket.resolve(approval, "approved");
      const { item } = await ticket.end();
      if (item.tag !== "closed") expect.unreachable();
      expect([world.items.size, world.runs.size, world.approvals.size]).toStrictEqual([1, 1, 1]);
      expect(world.count("effect.dispatch.v1")).toBe(4);
      clean(ticket);
    });
  });

  // Why: a ticket that was merged must not be worked on again when its start comes twice.
  it("a second start of an ended ticket does not run it again", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      await ticket.start();
      await ticket.resolve(await ticket.asked(), "denied");
      await ticket.end();
      // Both a refused start and one that finds the ended item are right.
      await Promise.allSettled([ticket.start().then(() => ticket.end())]);
      expect(ticket.world.count("intake.prepareAdmission.v1")).toBe(1);
    });
  });

  // Why: a call that a workflow gains without a line in the table must be seen here, with its name.
  it("a call without a line in the table fails with its name", async () => {
    const missing = "lease.release.v1";
    await lab.ticket(
      TABLE.filter(({ name }) => name !== missing),
      async (ticket) => {
        await ticket.start();
        expect(await ticket.world.roundStarted.next()).toBe("workflow_failed");
        expect(ticket.world.problems).toStrictEqual([`${missing} was called, but has no line`]);
        await ticket.command("cancel");
        await ticket.end();
      },
    );
  });

  describe("an own kind with two writing stages", () => {
    let ownRoot: string | undefined;
    afterEach(async () => {
      if (ownRoot) await rm(ownRoot, { recursive: true, force: true });
      ownRoot = undefined;
    });

    async function loadTwoWriterKind() {
      const packs = await loadPacks();
      const base = packs.workTypes.find(({ definition }) => definition.typeId === "ticket_with_review");
      if (!base) expect.unreachable();
      const entry = twoWriterKind(packs.workTypes, "two-stage-change");
      entry.description = "Write tests in implement and complete the implementation in complete.";

      ownRoot = await mkdtemp(join(tmpdir(), "own-two-writers-"));
      await mkdir(join(ownRoot, "work-types"));
      await writeFile(join(ownRoot, "work-types", "two-stage-change.yaml"), stringify(entry));
      const loaded = await loadOwnWorkTypes(ownRoot, packs, whyOwnWorkTypeCannotRun);
      expect([...loaded.refused]).toStrictEqual([]);
      const [own] = loaded.entries;
      if (!own) expect.unreachable();
      return { packs, own, single: { ...base, definition: { ...base.definition, typeId: own.definition.typeId } } };
    }

    async function runTwoWriters(scenario: {
      providers?: string[];
      firstExit: number;
      secondCommit?: string;
      secondExit?: number;
      secondFailure?: "no_commit" | "change_checks_failed";
      startedBeforeUpdate?: boolean;
    }) {
      const { packs, own, single } = await loadTwoWriterKind();
      const pinned = scenario.startedBeforeUpdate ? single : own;
      let installed = pinned;
      const providers = scenario.providers ?? ["claude", "codex", "agy"];
      const writerChain = providers.slice(0, 2).map((id) => `${id}-code`);
      const reviewChain = providers.map((id) => `${id}-review`);
      const bindings = { lead: { chain: writerChain }, validator: { chain: reviewChain } };
      const allProfiles = [...writerChain, ...reviewChain];
      const providerOf = (id: string) => id.split("-")[0] ?? id;
      const { manifest } = aRelease({ profiles: allProfiles });
      for (const p of manifest.profiles) p.provider = providerOf(p.profileId);
      const profiles = Object.fromEntries(
        allProfiles.map((id) => [
          id,
          {
            provider: providerOf(id),
            model: "model",
            effort: "high",
            modelClass: id.endsWith("review") ? "review" : "coding",
          },
        ]),
      );
      const workerProfiles = manifest.profiles.map(({ profileId, provider, cli, adapter }) => ({
        variant: "ready" as const,
        profileId,
        provider,
        providerAccountRef: `${provider}-account`,
        pollQuota: false,
        cliVersion: cli.version,
        cliDigest: cli.digest,
        adapterVersion: adapter.version,
        configDigest: adapter.digest,
      }));
      const writes = writesIn(packs.roles);
      const resolver = (projectId: ProjectId) =>
        shipping({ ...shippingFixture, projectId, workTypes: [installed], writes });
      const routeSteps: { stageId: string; traversalId: string; traversalSeq: number }[] = [];
      const stageRuns = new Map<string, Awaited<ReturnType<Reads["traversalRuns"]>>[number]>();
      const summaries = new Map<string, ChangeSummary>();
      const journals = new Map<string, string>();
      const chosenProviders: { stageId: string; provider: string }[] = [];
      let seenStart: Awaited<ReturnType<ReturnType<typeof shipping>["earlier"]>>;
      let seenReviewed: Awaited<ReturnType<ReturnType<typeof shipping>["reviewed"]>>;
      function makeReads(itemId: string): Reads {
        const current = routeSteps.at(-1);
        const currentRun = current && stageRuns.get(current.traversalId);
        const itemRow = { ...fixtureItem, workType: pinned.definition.typeId, route: routeSteps };
        const intakeRow = {
          ...storedIntake,
          itemId,
          workType: own.definition.typeId,
          baseRevision: commit("0"),
        };
        return fixtureRead({
          work: async () => ({
            item: itemRow,
            intake: intakeRow,
            ...(current && { traversal: { stageId: current.stageId, traversalId: current.traversalId } }),
            runs: currentRun ? [{ ...currentRun, reserved: false }] : [],
          }),
          itemWorkType: async () => ({ entry: pinned, own: true }),
          item: async () => itemRow,
          intake: async () => intakeRow,
          traversalRuns: async (_, pass) => {
            const found = stageRuns.get(pass);
            return found ? [found] : [];
          },
          changeSummary: async (_, head) => summaries.get(head) ?? null,
          runResult: async (runId) => journals.get(runId) ?? null,
          runStart: async () => seenStart ?? null,
          committedTurn: secondWriterTurn(commit("a"), scenario.secondFailure),
          earlierPass: async () => null,
          itemAttemptUsage: async () =>
            [...stageRuns.entries()].map(([traversalId, row]) => {
              const stageId = routeSteps.find((s) => s.traversalId === traversalId)?.stageId ?? null;
              return {
                ...fixtureAttempt(row, traversalId, stageId === "review"),
                stageId,
              };
            }),
        });
      }

      const changes = [
        standIn("pipeline.recordTransition.v1", (world) => async (input) => {
          if (input.enteredStage) {
            const { stageId, traversalId } = input.enteredStage;
            routeSteps.push({ stageId, traversalId, traversalSeq: routeSteps.length + 1 });
            if (stageId === "review") installed = own;
          }
          return recordTransition(world)(input);
        }),
        standIn("session.workerStatus.v1", () => async (input) => ({ ...input, profiles: workerProfiles })),
        standIn("scheduling.chooseProfile.v1", (world) => async (input) => {
          const baseChoice = await run.chooseProfile(world)(input);
          if (baseChoice.variant !== "selected") return baseChoice;
          const currentStage = world.known(
            routeSteps.find((s) => s.traversalId === input.traversalId),
            "current stage",
          );
          if (currentStage.stageId === "implement") {
            chosenProviders.push({ stageId: "implement", provider: "claude" });
            return {
              ...baseChoice,
              profileId: "claude-code",
              provider: "claude",
              providerAccountRef: "claude-account",
            };
          }
          const review = currentStage.stageId === "review";
          if (review) {
            const ship = resolver(world.projectId);
            seenReviewed = await ship.reviewed(input.itemId, input.traversalId, makeReads(input.itemId));
          }
          const role = packs.roles.find((r) => r.roleId === (review ? "validator" : "lead"));
          if (!role) return world.refuse("missing role");
          const choice = await selectProfile(input, {
            manifest,
            role,
            attempts: review ? undefined : await makeReads(input.itemId).itemAttemptUsage(input.itemId),
            values: {
              "user.model_profiles.{id}": profiles,
              "project.bindings.{role}": bindings,
            },
            pools: async (id) => [
              { provider: providerOf(id), providerAccountRef: `${providerOf(id)}-account`, totalSlots: 2 },
            ],
            earlier: async () => undefined,
            writers: async () => seenReviewed?.writers,
            explain: async () => {},
            waits: async () => {},
            quota: async (query) =>
              query.provider === "codex"
                ? {
                    ...query,
                    revision: 1,
                    unavailableAt: null,
                    outage: null,
                    limit: null,
                    readings: [
                      {
                        observedAt: new Date().toISOString(),
                        measurementQuality: "reported",
                        evidenceRef: "reading",
                        window: { kind: "day", unit: "percent", remaining: 90, limitReached: false },
                      },
                    ],
                  }
                : undefined,
          });
          if (choice.variant === "selected")
            chosenProviders.push({ stageId: currentStage.stageId, provider: choice.provider });
          return choice;
        }),
        standIn("scheduling.admit.v1", (world) => async (input) => run.admitProfile(world, input.profileId)(input)),
        standIn("session.runTurn.v1", (world) => async (input) => {
          const live = world.live(input.fence);
          const work = world.known(live.work, "run work");
          const currentStage = world.known(
            routeSteps.find((s) => s.traversalId === work.traversalId),
            "turn stage",
          );
          const ship = resolver(world.projectId);
          const read = makeReads(work.itemId);
          const assignmentId = checked(work.assignmentId, validateAssignmentId);
          if (currentStage.stageId === "complete") seenStart = await ship.earlier(work, read);
          const done = await run.runTurn(world)(input);
          if (done.variant !== "completed") return done;
          const journalId = `journal-${String(journals.size + 1).repeat(64)}`;
          journals.set(input.fence.runId, journalId);
          const turnRow = world.turn(input.logicalTurn);
          const isImplement = currentStage.stageId === "implement";
          const head = isImplement
            ? commit("a")
            : currentStage.stageId === "complete"
              ? scenario.secondCommit
              : undefined;
          const exitCode = isImplement ? scenario.firstExit : (scenario.secondExit ?? 0);
          if (currentStage.stageId === "review") turnRow.review = "approve";
          if (head) {
            turnRow.journal = { ref: done.journalRef, digest: done.journalDigest, head };
            summaries.set(head, {
              ...fixtureChange,
              baseRevision: commit("0"),
              headRevision: head,
              diffRef: `diff-${head}`,
              diffDigest: digest(head),
              commitCount: head === commit("a") ? 1 : 2,
              checks: [{ command: "pnpm run check:changed", end: { variant: "exited", exitCode } }],
            });
          } else {
            turnRow.journal = { ref: done.journalRef, digest: done.journalDigest };
          }
          stageRuns.set(work.traversalId, {
            itemId: work.itemId,
            runId: input.fence.runId,
            assignmentId,
            provider: world.known(chosenProviders.at(-1), "writer").provider,
            phase: "completed",
            headRevision: head ?? null,
          });
          if (!head) {
            const { wipCommit: _, ...withoutCommit } = done;
            return withoutCommit;
          }
          return { ...done, wipCommit: head };
        }),
        standIn("pipeline.assessStage.v1", (world) => async (input) => {
          if (input.acceptedRevisionRef === undefined && writes(pinned.definition.typeId, input.stageId, pinned)) {
            const spy = spyOn(db, "readTogether").mockImplementation(async (_, fn) => fn(makeReads(input.itemId)));
            try {
              const result = await pipelineActivities({
                context: { projectId: world.projectId } as db.ProjectContext,
                producer: { kind: "service", actorId: "worker", instanceId: "local" },
                servingBuild: "test",
                closeApprovals: async () => {},
                workTypes: [installed],
                writes,
              })["pipeline.assessStage.v1"](input);
              if (result.variant === "passed") world.traversal(input).assessmentRef = result.evidence.assessmentRef;
              return result;
            } finally {
              spy.mockRestore();
            }
          }
          return assessStage(world)(input);
        }),
        standIn("gate.planShip.v1", (world) => async (input) => {
          const ship = resolver(world.projectId);
          const source = await ship.source(
            {
              projectId: input.projectId,
              itemId: input.itemId,
              stageId: "ship",
              traversalId: input.traversalId,
              requestId: "ship",
            },
            makeReads(input.itemId),
          );
          if (!source) return world.refuse("no passing finished change to ship", "stale_revision");
          return planShip(world)(input);
        }),
      ];

      const table = TABLE.map((line) => changes.find((change) => change.name === line.name) ?? line);
      const start = async (projectId: ProjectId) => {
        const source = await ticketSource(projectId);
        const built = buildWorkItemStart(
          {
            projectId,
            connectorInstanceId: "tickets-1",
            allowedTeamIds: ["team-1"],
            provider: "claude",
            profileId: "claude-code",
            choices: {
              bindings,
              profiles,
            },
            workType: own.definition.typeId,
            riskRef: "risk-1",
            confidenceThreshold: 1,
            observeWindowMs: 60 * 60 * 1000,
            values: { "item.history_soft_limit": 10_000 },
          },
          pinned,
          source.ticket,
          1,
          true,
        );
        if (!built.ok) expect.unreachable(JSON.stringify(built));
        return built.value;
      };
      return {
        table,
        start,
        chosenProviders,
        summaries,
        seen: () => ({ start: seenStart, reviewed: seenReviewed }),
      };
    }

    it("delivers the combined change with an independent reviewer after the second writer repairs a red first stage", async () => {
      const state = await runTwoWriters({ firstExit: 1, secondCommit: commit("b"), secondExit: 0 });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          const approval = await ticket.asked();
          nothingShipped(ticket);
          await ticket.resolve(approval, "approved");
          const { item, lastEscalation } = await ticket.end();
          expect([item.tag, lastEscalation]).toStrictEqual(["closed", null]);
          expect(ticket.world.codeHost).toStrictEqual({
            main: mergeOf(commit("b")),
            branch: commit("b"),
            pullRequest: "merged",
          });
          expect(ticket.world.count("gate.verifyMain.v1")).toBe(1);
          expect(state.seen().start).toMatchObject({ headRevision: commit("a"), adoptable: true });
          expect(state.summaries.get(commit("b"))?.commitCount).toBe(2);
          expect(state.seen().reviewed).toMatchObject({
            workspace: { baseRevision: commit("b") },
            review: { baseRevision: commit("0"), diffDigest: digest(commit("b")) },
            writers: { providers: ["codex", "claude"], delegated: false, twoStages: true },
          });
          expect(state.chosenProviders).toStrictEqual([
            { stageId: "implement", provider: "claude" },
            { stageId: "complete", provider: "codex" },
            { stageId: "review", provider: "agy" },
          ]);
          clean(ticket);
        },
        state.start,
      );
    });

    it("leaves a reviewer with two providers even when the other provider has more quota", async () => {
      const state = await runTwoWriters({ providers: ["claude", "codex"], firstExit: 1, secondCommit: commit("b") });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          const approval = await ticket.asked();
          expect(state.chosenProviders).toStrictEqual([
            { stageId: "implement", provider: "claude" },
            { stageId: "complete", provider: "claude" },
            { stageId: "review", provider: "codex" },
          ]);
          await ticket.resolve(approval, "approved");
          await ticket.end();
          expect(ticket.world.codeHost.main).toBe(mergeOf(commit("b")));
          clean(ticket);
        },
        state.start,
      );
    });

    it("merges the first writer's passing commit when the second writer keeps it unchanged", async () => {
      const state = await runTwoWriters({ providers: ["claude"], firstExit: 0 });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          await ticket.resolve(await ticket.asked(), "approved");
          const { item, lastEscalation } = await ticket.end();
          expect([item.tag, lastEscalation]).toStrictEqual(["closed", null]);
          expect(ticket.world.codeHost.main).toBe(mergeOf(commit("a")));
          expect(state.seen().reviewed).toMatchObject({
            workspace: { baseRevision: commit("a") },
            review: { baseRevision: commit("0") },
            writers: { providers: ["claude"], delegated: false, twoStages: true },
          });
          expect(state.chosenProviders.at(-1)).toStrictEqual({ stageId: "review", provider: "claude" });
          clean(ticket);
        },
        state.start,
      );
    });

    for (const [description, scenario, reason] of [
      [
        "the final commit fails the check",
        { firstExit: 1, secondCommit: commit("b"), secondExit: 1 },
        "change_checks_failed",
      ],
      ["the second writer keeps a failing commit", { firstExit: 1 }, "change_checks_failed"],
      [
        "the check fails on an unchanged commit",
        { firstExit: 0, secondFailure: "change_checks_failed" },
        "change_checks_failed",
      ],
      ["the second writer leaves uncommitted edits", { firstExit: 0, secondFailure: "no_commit" }, "no_change_summary"],
    ] as const) {
      it(`withholds delivery when ${description}`, async () => {
        const state = await runTwoWriters(scenario);
        await lab.ticket(
          state.table,
          async (ticket) => {
            await ticket.start();
            expect(await ticket.world.roundStarted.next()).toBe(reason);
            nothingShipped(ticket);
            expect(state.chosenProviders.some(({ stageId }) => stageId === "review")).toBe(false);
            await ticket.command("cancel");
            await ticket.end();
          },
          state.start,
        );
      });
    }

    it("finishes an open ticket on its original single-writer plan after the kind changes", async () => {
      const state = await runTwoWriters({ firstExit: 0, startedBeforeUpdate: true });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          await ticket.resolve(await ticket.asked(), "approved");
          const { item, lastEscalation } = await ticket.end();
          expect([item.tag, lastEscalation]).toStrictEqual(["closed", null]);
          expect(ticket.world.codeHost.main).toBe(mergeOf(commit("a")));
          expect(state.chosenProviders.map(({ stageId }) => stageId)).toStrictEqual(["implement", "review"]);
          clean(ticket);
        },
        state.start,
      );
    });
  });

  describe("reviewers after a correction", () => {
    let hostRoot: string | undefined;
    afterEach(async () => {
      if (hostRoot) await rm(hostRoot, { recursive: true, force: true });
      hostRoot = undefined;
    });

    interface RecordedReview {
      readonly round: number;
      readonly assignmentId: string;
      readonly profileId: string;
      readonly provider: string;
      readonly providerAccountRef: string;
      readonly model: string;
      readonly effort: string;
      readonly decision: keyof typeof CONVERSATION_REPORTS | "fresh";
      readonly report: string | undefined;
      readonly nativeSessionId: string;
    }

    async function setupCorrectionReview(options: {
      quota: (
        round: number,
        query: { provider: string; providerAccountRef: string },
        chosenInRound: number,
      ) => {
        remaining: number;
        limited?: boolean;
      };
    }) {
      hostRoot = await mkdtemp(join(tmpdir(), "whole-path-reviewers-"));
      const root = hostRoot;
      const packs = await loadPacks();
      const validator = packs.roles.find((r) => r.roleId === "validator");
      if (!validator) expect.unreachable();
      const profileSettings = {
        "agy-code": {
          provider: "agy",
          account: "agy-host-login",
          model: "agy-coder-1",
          effort: "high",
          modelClass: "coding",
        },
        "claude-review": {
          provider: "claude",
          account: "host-login",
          model: "claude-opus-4-6",
          effort: "high",
          modelClass: "review",
        },
        "codex-review": {
          provider: "codex",
          account: "codex-host-login",
          model: "gpt-5.4",
          effort: "high",
          modelClass: "review",
        },
        "newcomer-review": {
          provider: "newcomer",
          account: "newcomer-host-login",
          model: "newcomer-reviewer-1",
          effort: "medium",
          modelClass: "review",
        },
      } as const;
      type ProfileKey = keyof typeof profileSettings;
      const allProfileIds = Object.keys(profileSettings) as ProfileKey[];
      const reviewChain: ProfileKey[] = ["claude-review", "codex-review", "newcomer-review"];
      const { manifest } = aRelease({ profiles: allProfileIds });
      for (const entry of manifest.profiles) {
        entry.provider = profileSettings[entry.profileId as ProfileKey].provider;
      }
      const values = {
        "user.model_profiles.{id}": Object.fromEntries(
          allProfileIds.map((id) => {
            const { account: _, ...setting } = profileSettings[id];
            return [id, setting];
          }),
        ),
        "project.bindings.{role}": {
          lead: { chain: ["agy-code"] },
          validator: { chain: reviewChain },
        },
      };
      const workerProfiles = manifest.profiles.map(({ profileId, provider, cli, adapter }) => ({
        variant: "ready" as const,
        profileId,
        provider,
        providerAccountRef: profileSettings[profileId as ProfileKey].account,
        pollQuota: false,
        cliVersion: cli.version,
        cliDigest: cli.digest,
        adapterVersion: adapter.version,
        configDigest: adapter.digest,
      }));

      const routeSteps: { stageId: string; traversalId: string }[] = [];
      const slots = new Set<string>();
      const chosenByRun = new Map<
        string,
        {
          round: number;
          traversalId: string;
          assignmentId: string;
          profileId: ProfileKey;
          provider: string;
          providerAccountRef: string;
        }
      >();
      const completedReviews: {
        traversalId: string;
        assignmentId: string;
        review: LastReview;
      }[] = [];
      const reviews: RecordedReview[] = [];
      let reviewRound = 0;
      let chosenInRound = 0;

      const changes: Line[] = [
        standIn("pipeline.recordTransition.v1", (world) => async (input) => {
          if (input.enteredStage) {
            routeSteps.push({
              stageId: input.enteredStage.stageId,
              traversalId: input.enteredStage.traversalId,
            });
            if (input.enteredStage.stageId === "review") {
              reviewRound += 1;
              chosenInRound = 0;
            }
          }
          return recordTransition(world)(input);
        }),
        standIn("releases.resolveRuntime.v1", (world) => async (input) => ({
          ...(await run.resolveRuntime(world)(input)),
          bigChange: true,
        })),
        standIn("session.workerStatus.v1", () => async (input) => ({
          ...input,
          profiles: workerProfiles,
        })),
        standIn("scheduling.chooseProfile.v1", (world) => async (input) => {
          const base = await run.chooseProfile(world)(input);
          if (base.variant !== "selected") return base;
          const stage = world.known(
            routeSteps.find((s) => s.traversalId === input.traversalId),
            "current stage",
          );
          if (stage.stageId === "implement") {
            return {
              ...base,
              profileId: "agy-code",
              provider: "agy",
              providerAccountRef: "agy-host-login",
            };
          }
          const roundNow = reviewRound;
          const seenChoices = chosenInRound++;
          const last = completedReviews.findLast(
            (r) => r.assignmentId === input.assignmentId && r.traversalId !== input.traversalId,
          )?.review;
          const choice = await selectProfile(input, {
            manifest,
            role: validator,
            values,
            pools: async (id) => {
              const entry = profileSettings[id as ProfileKey];
              return entry ? [{ provider: entry.provider, providerAccountRef: entry.account, totalSlots: 2 }] : [];
            },
            earlier: async () => undefined,
            lastReview: async () => last,
            writers: async () => ({ providers: ["agy"], delegated: false }),
            explain: async () => {},
            waits: async () => {},
            quota: async (query) => {
              const state = options.quota(roundNow, query, seenChoices);
              const observedAt = new Date().toISOString();
              return {
                projectId: world.projectId,
                provider: query.provider,
                providerAccountRef: query.providerAccountRef,
                revision: roundNow,
                unavailableAt: null,
                outage: null,
                limit: state.limited
                  ? {
                      observedAt,
                      retryAt: new Date(Date.now() + 3_600_000).toISOString(),
                      consecutiveFailures: 1,
                    }
                  : null,
                readings: [
                  {
                    observedAt,
                    measurementQuality: "reported" as const,
                    evidenceRef: "reading-1",
                    window: {
                      kind: "week",
                      unit: "percent" as const,
                      remaining: state.remaining,
                      limitReached: state.limited === true,
                    },
                  },
                ],
              };
            },
          });
          if (choice.variant === "selected") {
            chosenByRun.set(input.fence.runId, {
              round: roundNow,
              traversalId: input.traversalId,
              assignmentId: input.assignmentId,
              profileId: choice.profileId as ProfileKey,
              provider: choice.provider,
              providerAccountRef: choice.providerAccountRef,
            });
          }
          return choice;
        }),
        standIn("scheduling.admit.v1", (world) => async ({ requestId, fence, assignmentId, profileId }) => {
          const live = world.live(fence);
          if (live.work?.assignmentId !== assignmentId)
            return world.refuse(`run ${live.runId} does not work on ${assignmentId}`);
          const expected = chosenByRun.get(fence.runId)?.profileId ?? "agy-code";
          if (profileId !== expected) return world.refuse(`profile ${profileId} was not chosen`);
          slots.add(requestId);
          world.slot = [...slots][0] ?? null;
          return { variant: "granted", reservationIds: [requestId], generation: 1, hostId: run.HOST };
        }),
        standIn("scheduling.release.v1", (world) => async ({ requestId, runId }) => {
          world.known(world.runs.get(runId), `run ${runId}`);
          if (!slots.delete(requestId)) return world.refuse(`slot ${requestId} was not held`);
          world.slot = [...slots][0] ?? null;
          return { variant: "released" };
        }),
        standIn("session.runTurn.v1", (world) => async (input) => {
          const done = await run.runTurn(world)(input);
          if (done.variant !== "completed") return done;
          const row = world.turn(input.logicalTurn);
          const work = world.known(world.live(input.fence).work, "run work");
          const stage = world.known(
            routeSteps.find((s) => s.traversalId === work.traversalId),
            "turn stage",
          );
          if (stage.stageId === "implement") {
            const head = input.logicalTurn.logicalTurnSeq === 1 ? commit("a") : commit("b");
            row.journal = { ref: done.journalRef, digest: done.journalDigest, head };
            return { ...done, wipCommit: head };
          }

          const { head: _, ...journalWithoutHead } = row.journal ?? expect.unreachable();
          row.journal = journalWithoutHead;
          const { wipCommit: __, ...withoutCommit } = done;
          const chosen = world.known(chosenByRun.get(input.fence.runId), "chosen review profile");
          const setting = profileSettings[chosen.profileId];
          const pin = world.known(
            manifest.profiles.find((p) => p.profileId === chosen.profileId),
            "manifest profile",
          );
          const currentHead = world.known(world.head(work.itemId), "writer head");
          const content: LaunchContent = {
            model: setting.model,
            effort: setting.effort,
            sandboxImageDigest: digest("image"),
            skills: [],
            rules: "Review the change.",
            workspace: { repository: "repo-1", baseRevision: currentHead },
            review: {
              baseRevision: commit("0"),
              diffDigest: digest(currentHead),
              journalId: done.journalRef,
              focus: chosen.assignmentId.endsWith("-design") ? "design" : "correctness",
            },
          };
          const binding: LaunchBinding = {
            itemId: work.itemId,
            profileId: chosen.profileId,
            cliVersion: pin.cli.version,
            cliDigest: pin.cli.digest,
            adapterVersion: pin.adapter.version,
            configDigest: pin.adapter.digest,
            factoryTools: ["record_evidence"],
            content,
            receipt: {
              projectId: input.logicalTurn.projectId,
              assignmentId: input.logicalTurn.assignmentId,
              sessionId: `session-${input.fence.runId}`,
              ...input.fence,
              provider: chosen.provider,
              assemblyDigest: digest({ runId: input.fence.runId }),
              launchContentDigest: digest(JSON.parse(JSON.stringify(content))),
              authorityCeilingRef: "ceiling-1",
            },
          };
          const host: Pick<
            SessionHostOptions,
            "root" | "hostId" | "accountKind" | "accountEmails" | "image" | "machine" | "committedRound" | "report"
          > = {
            root,
            hostId: run.HOST,
            accountKind: "host_login",
            accountEmails: [],
            image: "sandbox-base:local",
            committedRound: async ({ execution: { logicalTurn }, sequence, checkpointId }) => {
              const prior = world.turns.find(
                (t) =>
                  t.turn.assignmentId === logicalTurn.assignmentId &&
                  t.turn.logicalTurnSeq === sequence &&
                  t.state === "committed" &&
                  t.journal !== undefined,
              );
              if (!prior?.journal) return false;
              return (
                checkpointId ===
                `checkpoint-${digest({
                  projectId: logicalTurn.projectId,
                  assignmentId: logicalTurn.assignmentId,
                  logicalTurnSeq: sequence,
                  seal: prior.journal.digest,
                }).slice(7)}`
              );
            },
            report: () => {},
          };
          const parts = conversationParts(
            host,
            binding,
            chosen.providerAccountRef,
            content,
            { hosts: [] },
            WORKSPACE_TOOL_NAMES,
          );
          const round = completedRounds(host, binding, content, parts);
          if (!round) expect.unreachable();
          const claimed = await round.claim(input);
          const nativeSessionId =
            claimed.conversation?.ref.nativeSessionId ?? `native-${chosen.assignmentId}-round-${chosen.round}`;
          const decision = claimed.conversation ? "round_resumed" : (claimed.reason ?? "fresh");
          const report = decision === "fresh" ? undefined : CONVERSATION_REPORTS[decision];

          await round.save(input, done.journalDigest, {
            generation: input.fence.generation,
            binding: "legacy",
            bindingParts: parts,
            objective: "review objective",
            ticketDigest: digest("ticket"),
            roundInputs: [digest(currentHead)],
            ref: {
              project: input.logicalTurn.projectId,
              assignment: input.logicalTurn.assignmentId,
              nativeSessionId,
              promptDigest: digest("prompt"),
              cliVersion: pin.cli.version,
              cliDigest: pin.cli.digest,
              configDigest: pin.adapter.digest,
            },
          });

          row.review = chosen.round === 1 ? "ask_owner" : "approve";
          completedReviews.push({
            traversalId: chosen.traversalId,
            assignmentId: chosen.assignmentId,
            review: {
              profileId: chosen.profileId,
              provider: chosen.provider,
              providerAccountRef: chosen.providerAccountRef,
              model: setting.model,
              effort: setting.effort,
            },
          });
          reviews.push({
            round: chosen.round,
            assignmentId: chosen.assignmentId,
            profileId: chosen.profileId,
            provider: chosen.provider,
            providerAccountRef: chosen.providerAccountRef,
            model: setting.model,
            effort: setting.effort,
            decision,
            report,
            nativeSessionId,
          });
          return withoutCommit;
        }),
        standIn("gate.returnReview.v1", (world) => async ({ itemId }) => {
          const roundReviews = reviews.filter((r) => r.round === reviewRound);
          expect(roundReviews).toHaveLength(2);
          if (reviewRound === 1) {
            expect(world.head(itemId)).toBe(commit("a"));
            return { variant: "returned", ref: "two-objections", number: 1 };
          }
          expect(world.head(itemId)).toBe(commit("b"));
          return { variant: "not_needed" };
        }),
      ];

      const ticketWithReview = packs.workTypes.find(({ definition }) => definition.typeId === "ticket_with_review");
      if (!ticketWithReview) expect.unreachable();
      const table = TABLE.map((line) => changes.find((change) => change.name === line.name) ?? line);
      const start = async (projectId: ProjectId) => {
        const source = await ticketSource(projectId);
        const built = buildWorkItemStart(
          {
            projectId,
            connectorInstanceId: "tickets-1",
            allowedTeamIds: ["team-1"],
            provider: "claude",
            profileId: "agy-code",
            choices: {
              bindings: values["project.bindings.{role}"],
              profiles: values["user.model_profiles.{id}"],
            },
            workType: ticketWithReview.definition.typeId,
            riskRef: "risk-1",
            confidenceThreshold: 1,
            observeWindowMs: 60 * 60 * 1000,
            values: { "item.history_soft_limit": 10_000 },
          },
          ticketWithReview,
          source.ticket,
          1,
          true,
        );
        if (!built.ok) expect.unreachable(JSON.stringify(built));
        return built.value;
      };
      return { table, start, reviews };
    }

    it("continues both reviewers after a correction even when another provider has more quota", async () => {
      const state = await setupCorrectionReview({
        quota: (round, { provider }) => ({
          remaining: provider === "claude" ? 67 : provider === "codex" ? (round === 1 ? 50 : 95) : 40,
        }),
      });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          await ticket.resolve(await ticket.asked(), "approved");
          const end = await ticket.end();
          expect(end.item.tag).toBe("closed");
          expect(end.edgeCounters).toMatchObject({ impl_passed: 2, review_passed: 2, ship_sent_back: 1 });
          expect(ticket.world.codeHost.main).toBe(mergeOf(commit("b")));

          const round1 = state.reviews
            .filter((r) => r.round === 1)
            .sort((a, b) => a.assignmentId.localeCompare(b.assignmentId));
          const round2 = state.reviews
            .filter((r) => r.round === 2)
            .sort((a, b) => a.assignmentId.localeCompare(b.assignmentId));
          expect(round1).toHaveLength(2);
          expect(round1[1]?.assignmentId).toBe(`${round1[0]?.assignmentId}-design`);
          expect(round2.map((r) => r.assignmentId)).toStrictEqual(round1.map((r) => r.assignmentId));

          for (const [index, first] of round1.entries()) {
            const second = round2[index];
            if (!second) expect.unreachable();
            expect(first.provider).toBe("claude");
            expect(second).toMatchObject({
              assignmentId: first.assignmentId,
              profileId: "claude-review",
              provider: "claude",
              providerAccountRef: "host-login",
              model: "claude-opus-4-6",
              effort: "high",
              decision: "round_resumed",
              report: CONVERSATION_REPORTS.round_resumed,
              nativeSessionId: first.nativeSessionId,
            });
          }
          clean(ticket);
        },
        state.start,
      );
    });

    it("replaces only the reviewer whose provider reached its limit and reports the provider change", async () => {
      const state = await setupCorrectionReview({
        quota: (round, { provider }, chosenInRound) => {
          if (round === 1) {
            if (provider === "claude") return { remaining: chosenInRound === 0 ? 85 : 75 };
            if (provider === "codex") return { remaining: 80 };
            return { remaining: 70 };
          }
          if (provider === "claude") return { remaining: 0, limited: true };
          if (provider === "codex") return { remaining: 60 };
          return { remaining: 95 };
        },
      });
      await lab.ticket(
        state.table,
        async (ticket) => {
          await ticket.start();
          await ticket.resolve(await ticket.asked(), "approved");
          const end = await ticket.end();
          expect(end.item.tag).toBe("closed");
          expect(end.edgeCounters).toMatchObject({ impl_passed: 2, review_passed: 2, ship_sent_back: 1 });
          expect(ticket.world.codeHost.main).toBe(mergeOf(commit("b")));

          const round1 = state.reviews.filter((r) => r.round === 1);
          const round2 = state.reviews.filter((r) => r.round === 2);
          expect(round1).toHaveLength(2);
          expect(round2).toHaveLength(2);

          const limitedFirst = round1.find((r) => r.provider === "claude");
          const continuingFirst = round1.find((r) => r.provider === "codex");
          if (!limitedFirst || !continuingFirst) expect.unreachable();

          const replaced = round2.find((r) => r.assignmentId === limitedFirst.assignmentId);
          const continued = round2.find((r) => r.assignmentId === continuingFirst.assignmentId);
          if (!replaced || !continued) expect.unreachable();

          expect(replaced).toMatchObject({
            assignmentId: limitedFirst.assignmentId,
            profileId: "newcomer-review",
            provider: "newcomer",
            providerAccountRef: "newcomer-host-login",
            decision: "provider_changed",
            report: "A new agent took over because another provider was chosen",
          });
          expect(replaced.nativeSessionId).not.toBe(limitedFirst.nativeSessionId);
          expect(replaced.report).not.toContain("account");

          expect(continued).toMatchObject({
            assignmentId: continuingFirst.assignmentId,
            profileId: continuingFirst.profileId,
            provider: "codex",
            providerAccountRef: "codex-host-login",
            model: continuingFirst.model,
            effort: continuingFirst.effort,
            decision: "round_resumed",
            report: CONVERSATION_REPORTS.round_resumed,
            nativeSessionId: continuingFirst.nativeSessionId,
          });
          clean(ticket);
        },
        state.start,
      );
    });
  });
});
