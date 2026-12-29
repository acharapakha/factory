// The item and run workflows together, from intake to a merged change, on the activities of table.ts.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { startFromTicket, ticketSource } from "./intake-start.ts";
import { mergeOf, takeTurn } from "./item-stand-ins.ts";
import { Lab, type Ticket } from "./lab.ts";
import * as run from "./run-stand-ins.ts";
import { standIn, TABLE } from "./table.ts";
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
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.close());

  // Why: this is the product. The commit the run made, and no other, is merged once, after the owner approved it.
  test("a ticket goes from its start to a merged change", async () => {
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

  test("a stage turn is refused for an unknown traversal or one the item has left", async () => {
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
  test("the start built from a ticket goes to a merged change", async () => {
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
  test("a ticket switches providers before asking once and shipping the replacement's commit", async () => {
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

  for (const [state, escalation] of [
    ["denied", "rejected"],
    ["expired", "approval_expired"],
  ] as const) {
    // Why: without a yes from the owner nothing may leave the machine, and the item must end instead of waiting on.
    test(`an approval that is ${state} ships nothing`, async () => {
      await lab.ticket(TABLE, async (ticket) => {
        await ticket.start();
        await ticket.resolve(await ticket.asked(), state);
        const { item, lastEscalation } = await ticket.end();
        expect([item.tag, lastEscalation]).toStrictEqual(["failed", escalation]);
        nothingShipped(ticket);
        clean(ticket);
      });
    });
  }

  // Why: a lost host must cost one attempt, not the ticket, and the work of the new attempt is what gets merged.
  test("a turn lost with its host is done again by a new attempt", async () => {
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
  test("a stopped run waits, and a resume starts its step again in a new session", async () => {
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

  // Why: a host that is lost each time must end the item with nothing shipped and nothing held.
  test("a run that is lost each time ends the item", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      world.losses = Number.POSITIVE_INFINITY;
      await ticket.start();
      const { item, lastEscalation } = await ticket.end();
      expect([item.tag, lastEscalation]).toStrictEqual(["failed", "task_failed_after_retries"]);
      nothingShipped(ticket);
      clean(ticket);
    });
  });

  // Why: a run waits for an answer to a due check-in before it goes on. Nobody looks at one yet, so the item has to let
  // the run go on, or both wait for ever.
  test("a run with a check-in due is let go on and finishes", async () => {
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

  // Why: a run that has to leave its provider ends without a result. No other run is started for it, so the item must
  // end and say why.
  test("a run that needs another provider ends the item with that reason", async () => {
    await lab.ticket(TABLE, async (ticket) => {
      const { world } = ticket;
      world.losses = 1;
      world.providerGone = true;
      await ticket.start();
      const { item, lastEscalation } = await ticket.end();
      expect([item.tag, lastEscalation]).toStrictEqual(["failed", "run_needs_another_provider"]);
      nothingShipped(ticket);
      clean(ticket);
    });
  });

  // Why: two starts of one ticket must not become two runs, two approvals or two merges.
  test("a second start of a running ticket joins the first", async () => {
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
  test("a second start of an ended ticket does not run it again", async () => {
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
  test("a call without a line in the table fails with its name", async () => {
    const missing = "lease.release.v1";
    await lab.ticket(
      TABLE.filter(({ name }) => name !== missing),
      async (ticket) => {
        await ticket.start();
        // The item fails on the refused call, or handles it: the world has noted it either way.
        await Promise.allSettled([ticket.end()]);
        expect(ticket.world.problems).toStrictEqual([`${missing} was called, but has no line`]);
      },
    );
  });
});
