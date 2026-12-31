// Every way in which the run of a review can end, with the real item and run workflows, and whether the item goes on.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { JournalRef, LogicalTurn, RunId } from "@acharapakha/factory-contracts";
import { validateAssignmentId, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import type { WorkItemStart } from "@acharapakha/factory-features/pipeline/workflows";
import { ApplicationFailure, CancelledFailure } from "@temporalio/workflow";
import type { StandIn } from "./item-stand-ins.ts";
import * as item from "./item-stand-ins.ts";
import { checked, itemStart, Lab, shippedType } from "./lab.ts";
import * as run from "./run-stand-ins.ts";
import { type Line, standIn, TABLE } from "./table.ts";
import type { World } from "./world.ts";

/** Longer than the lab waits in real time, shorter than a turn's heartbeat and a fence's timeout. */
const LIMIT_MS = 25_000;

/** The item's second run is its review. The first has closed by then. */
const reviewing = (world: World) => world.runs.size > 1;
const lineOf = (name: ActivityName): Line => TABLE.find((line) => line.name === name) ?? expect.unreachable(name);

/** The activity as it is, but in the review it fails: for good, or each time it is tried again. */
function fails(name: ActivityName, how: "for good" | "for ever" = "for good", when = (_: unknown) => true): Line {
  const bind = (world: World) => {
    const bound = lineOf(name).bind(world);
    const apply = async (target: typeof bound.run, self: unknown, input: unknown[]): Promise<unknown> => {
      if (!reviewing(world) || !when(input[0])) return Reflect.apply(target, self, input);
      throw how === "for good" ? ApplicationFailure.nonRetryable("refused", "invalid_request") : new Error("no answer");
    };
    return { name, run: new Proxy(bound.run, { apply }) };
  };
  return { name, bind };
}
const has = (input: unknown, key: string, value: string) =>
  typeof input === "object" && input !== null && Reflect.get(input, key) === value;
/** Between its turns a run gives its slot back and reads its mail, too, and can't go on without that. */
const atEnd = (input: unknown) => !has(input, "reason", "wait") && !has(input, "variant", "turn_start");
const refusedFence = fails("session.fenceAttempt.v1", "for good", (input) => !has(input, "variant", "new_attempt"));
const refusedEnd = fails("session.recordTransition.v1", "for good", (input) => has(input, "toState", "cancelled"));

/**
 * A turn that ends well. In the review it makes no commit, and its answer is an objection, the one that must not get lost.
 */
const works: StandIn<"session.runTurn.v1"> = (world) => async (input) => {
  const done = await run.runTurn(world)(input);
  if (!reviewing(world) || done.variant !== "completed") return done;
  const row = world.turn(input.logicalTurn);
  const { head: _, ...journal } = row.journal ?? expect.unreachable();
  row.journal = journal;
  row.review = "ask_owner";
  const { wipCommit: __, ...read } = done;
  return read;
};

type Journal = "lost" | "exposed" | "started" | "missing" | "unreadable";
type End = "cut off" | "well" | "lost" | "at once";
/**
 * The review's turn works until its journal is asked for, and is then cut off, or ends `well` all the same. The host
 * can also `lose` it at once. Each read of the journal gets the next of these answers, and the last one again. A run
 * that is stopped and resumed has a `second` turn.
 */
function turn(
  journals: readonly [Journal, ...Journal[]],
  end: End = "cut off",
  second?: { readonly journal: Journal; readonly end: End },
): Line[] {
  const plans = [{ journals, end }, ...(second ? [{ journals: [second.journal], end: second.end }] : [])].map(
    (plan) => ({ ...plan, asked: Promise.withResolvers<void>(), reads: 0 }),
  );
  /** The plan of each turn, in the order in which they are handed out. A repeat of the last one has its plan, too. */
  const given = new Map<number, (typeof plans)[number]>();
  const planOf = ({ logicalTurnSeq }: LogicalTurn) => {
    const plan = given.get(logicalTurnSeq) ?? plans[Math.min(given.size, plans.length - 1)] ?? expect.unreachable();
    given.set(logicalTurnSeq, plan);
    return plan;
  };
  return [
    standIn("session.runTurn.v1", (world) => async (input) => {
      if (!reviewing(world)) return works(world)(input);
      const { end, asked } = planOf(input.logicalTurn);
      world.turnStarted.push(input.fence.runId);
      if (end === "at once") return works(world)(input);
      if (end === "lost") {
        const loss = { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" };
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
      }
      // A deadline or an owner command makes the run ask. Only a deadline needs the turn to let time skip.
      world.hold = asked;
      await (world.skipUntil?.(asked.promise) ?? asked.promise);
      if (end === "well") return works(world)(input);
      throw new CancelledFailure("stopped");
    }),
    standIn("session.readJournal.v1", (world) => async (input): Promise<JournalRef> => {
      const { projectId, runId, logicalTurn, fence } = input;
      world.live(fence);
      const plan = planOf(logicalTurn);
      const journal = plan.journals[Math.min(plan.reads, plan.journals.length - 1)];
      plan.reads += 1;
      plan.asked.resolve();
      if (journal === "unreadable") throw ApplicationFailure.nonRetryable("unreadable", "journal_unavailable");
      if (journal === "missing") return { variant: "missing", projectId, runId, logicalTurn };
      const row = world.turn(logicalTurn);
      const id = { journalId: "journal-review", digest: digest("journal-review") };
      const found = { variant: "found", projectId, runId, logicalTurn, fence: row.fence, batchId: row.batchId, ...id };
      if (journal === "started") return { ...found, variant: "found", phase: "started" };
      const reason = journal === "exposed" ? "protected_value_shown" : "interrupted";
      const loss = { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason } as const;
      return { ...found, variant: "found", phase: "lost", loss };
    }),
  ];
}

/** The last fence of the review takes until its time is over, so the run has completed and the cancel finds it closing. */
function closesLate(then: "stored" | "refused"): Line {
  return standIn("session.fenceAttempt.v1", (world) => async (input) => {
    if (reviewing(world) && input.variant === "stop") {
      await world.known(world.passLimit, "review limit")();
      if (then === "refused") throw ApplicationFailure.nonRetryable("refused", "invalid_request");
    }
    return run.fenceAttempt(world)(input);
  });
}

/**
 * The owner pauses the item while the review works, and that is stored only once the review has closed and its time is
 * over. So the item learns of both together, and there is no run any more that a cancel could reach.
 */
function pausedPastTheEnd(): Line[] {
  const paused = Promise.withResolvers<void>();
  let review: RunId | undefined;
  return [
    standIn("session.runTurn.v1", (world) => async (input) => {
      if (reviewing(world)) {
        world.turnStarted.push(input.fence.runId);
        review = input.fence.runId;
        world.hold = paused;
        await paused.promise;
      }
      return works(world)(input);
    }),
    standIn("pipeline.recordTransition.v1", (world) => async (input) => {
      if (input.toState === "paused") {
        paused.resolve();
        await world.known(world.passLimit, "review limit")(world.known(review, "review run"));
      }
      return item.recordTransition(world)(input);
    }),
  ];
}

const UNPROVEN = "run_end_unproven";
const SHOWN = "protected_value_shown";
/** The item goes on to its owner: with what the review said, or without it. */
const IN_TIME = "review_passed";
const WITHOUT = "review_failed";
/** What the owner does with the run alone. The item stays active. `turn` waits for the run's next turn. */
type Step = "turn" | "stop" | "resume" | "cancel" | "pause the item" | "resume the item";
const CANCELS: readonly Step[] = ["turn", "cancel"];
const PAUSE: readonly Step[] = ["turn", "pause the item", "resume the item"];
/** What the review meets, by which way the item goes on, or the reason why it ends, and what the owner does. */
type Row = readonly [name: string, lines: readonly Line[], end: string, steps?: readonly Step[]];
// Exercise both workflows together. Only the run's ordinary closing fence can authorize a skipped review.
function capped(decision: "spend_limit" | "spend_unknown", writer = false): Line[] {
  return [
    standIn("settings.snapshot.v1", (world) => async (input) => {
      const settings = await run.snapshot(world)(input);
      settings.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
      return settings;
    }),
    standIn("session.meterTurn.v1", (world) => async ({ logicalTurn, fence }) => ({
      logicalTurn,
      fence,
      decision: writer || reviewing(world) ? decision : "allow",
    })),
  ];
}

const ROWS: readonly Row[] = [
  ["a writer at its spending limit", capped("spend_limit", true), "spend_limit"],
  ["a writer with unknown spending", capped("spend_unknown", true), "spend_unknown"],
  ["a review at its spending limit", capped("spend_limit"), WITHOUT],
  ["a review with unknown spending", capped("spend_unknown"), WITHOUT],
  ["a spending refusal without a closing fence", [...capped("spend_limit"), refusedFence], UNPROVEN],
  ["nothing", [], IN_TIME],
  ["a cut off turn with its journal", turn(["lost"]), WITHOUT],
  ["a late good end", turn(["lost"], "well"), WITHOUT],
  ["a cut off turn that showed a protected value", turn(["exposed"]), SHOWN],
  ["a journal that says only that the turn began", turn(["started"]), UNPROVEN],
  ["no journal", turn(["missing"]), UNPROVEN],
  ["an unreadable journal", turn(["unreadable"]), UNPROVEN],
  // The review has a good end, and its time is over while the run closes. The cancel then reaches it, or comes too late.
  ["a completed run that the cancel reaches", [closesLate("stored")], IN_TIME],
  ["a completed run that the cancel reaches, and a refused fence", [closesLate("refused")], UNPROVEN],
  ["a completed run that has closed when its time is over", pausedPastTheEnd(), IN_TIME, PAUSE],
  [
    "a completed run that has closed when its time is over, and a refused fence",
    [...pausedPastTheEnd(), refusedFence],
    IN_TIME,
    PAUSE,
  ],
  ["a completed run in time, and a refused fence", [refusedFence], IN_TIME],
  ["a refused fence", [...turn(["lost"]), refusedFence], UNPROVEN],

  // The owner cancels the run alone, and the item stays active.
  ["a cut off turn with its journal, by the owner", turn(["lost"]), WITHOUT, CANCELS],
  ["a cut off turn that showed a protected value, by the owner", turn(["exposed"]), SHOWN, CANCELS],
  ["no journal, by the owner", turn(["missing"]), UNPROVEN, CANCELS],

  // The turn is lost, and its recovery fails.
  ["a lost turn whose journal is read only at the second try", turn(["unreadable", "exposed"], "lost"), SHOWN],
  ["a lost turn whose journal can't be read", turn(["unreadable"], "lost"), UNPROVEN],
  ["a shown value, and a turn that can't be given up", [...turn(["exposed"]), fails("session.abandonTurn.v1")], SHOWN],
  ["a shown value, and an end that can't be recorded", [...turn(["exposed"]), refusedEnd], SHOWN],
  ["a shown value, and a refused fence", [...turn(["exposed"]), refusedFence], SHOWN],

  // The host saw no turn and the run proved its fence. Only the review can be skipped.
  ["session.provision.v1 failing", [fails("session.provision.v1")], WITHOUT],
  [
    "the writer's session.provision.v1 refused for good",
    [
      standIn("session.provision.v1", () => async () => {
        throw ApplicationFailure.nonRetryable("refused", "invalid_request");
      }),
    ],
    "preparation_failed:invalid_request:provision",
  ],
  // Nothing was handed to an agent yet, so these end like a host that refuses.
  ["session.recordAssembly.v1 failing", [fails("session.recordAssembly.v1")], WITHOUT],
  ["session.bindRunToken.v1 failing", [fails("session.bindRunToken.v1")], WITHOUT],

  // A call that the run needs fails for good. What it did before is not known then, so its end shows nothing.
  ...(
    [
      "scheduling.chooseProfile.v1",
      "scheduling.admit.v1",
      "session.recordTransition.v1",
      "session.reserveTurn.v1",
      "session.prepareCommit.v1",
      "session.commitTurn.v1",
      "session.readTurn.v1",
    ] as const
  ).map((name): Row => [`${name} failing`, [fails(name)], UNPROVEN]),
  // The refused text says why the review never began.
  ...(["messaging.bindBatch.v1", "messaging.present.v1"] as const).map(
    (name): Row => [`${name} failing`, [fails(name)], "task_text_unusable"],
  ),
  ["session.abandonTurn.v1 failing", [...turn(["lost"]), fails("session.abandonTurn.v1")], UNPROVEN],
];
/** The run has to wait for its own limits here. */
const ENDLESS: readonly Row[] = [
  // Every step has a limit. Only the host must confirm that its session is gone.
  ...(
    ["scheduling.release.v1", "session.teardown.v1", "messaging.scanMailbox.v1", "context.recordSummary.v1"] as const
  ).flatMap((name): Row[] => {
    const end = name === "session.teardown.v1" ? UNPROVEN : IN_TIME;
    return [
      [`${name} failing at the end`, [fails(name, "for good", atEnd)], end],
      [`${name} without an end`, [fails(name, "for ever", atEnd)], end],
      [
        `${name} without an end after a cancel`,
        [...turn(["lost"]), fails(name, "for ever", atEnd)],
        end === UNPROVEN ? end : WITHOUT,
      ],
    ];
  }),
  [
    "a call that fails, and a release without an end",
    [fails("messaging.present.v1"), fails("scheduling.release.v1", "for ever", atEnd)],
    "task_text_unusable",
  ],
  ["a call without an end", [...turn(["lost"]), fails("session.abandonTurn.v1", "for ever")], UNPROVEN],
];

/** Counts the calls of the review: true from the second one on. */
const afterFirst = () => {
  let calls = 0;
  return () => ++calls > 1;
};
/** The first session of the review opens, and no later one. */
function noSandbox(): Line {
  const later = afterFirst();
  return standIn("session.provision.v1", (world) => async (input) => {
    if (!reviewing(world) || !later()) return run.provision(world)(input);
    return { variant: "auth_isolation_unsupported", credentialIsolationEvidenceRef: "isolation-2" };
  });
}
/** The assembly of a later session never answers. The owner acts when it is asked for. */
function noAssembly(): Line {
  const later = afterFirst();
  return standIn("session.recordAssembly.v1", (world) => async (input) => {
    if (!reviewing(world) || !later()) return run.recordAssembly(world)(input);
    world.turnStarted.push(input.fence.runId);
    throw new Error("no answer");
  });
}
const STOP: readonly Step[] = ["turn", "stop"];
/** The time of the review is long here, so it is the owner who ends it. */
const STOPPED: readonly Row[] = [
  ["a stop, then a cancel", turn(["lost"]), WITHOUT, [...STOP, "cancel"]],
  ["a stop without a journal, then a cancel", turn(["missing"]), UNPROVEN, [...STOP, "cancel"]],
  ["a stop that finds a shown value", turn(["exposed"]), SHOWN, ["turn", "stop"]],
  // A later turn gave the result, but the stopped one may have shown a protected value. Its journal is read once more.
  ...(
    [
      [["lost"], IN_TIME],
      [["missing"], UNPROVEN],
      [["started"], UNPROVEN],
      [["unreadable"], UNPROVEN],
      [["unreadable", "lost"], IN_TIME],
      [["unreadable", "exposed"], SHOWN],
      [["started", "exposed"], SHOWN],
    ] as const
  ).map(
    ([journals, end]): Row => [
      `a stop with the journal ${journals.join(", then ")}, a resume, and a good end`,
      turn(journals, "cut off", { journal: "lost", end: "at once" }),
      end,
      [...STOP, "resume"],
    ],
  ),
  ...(["lost", "missing"] as const).map(
    (journal): Row => [
      `a stop with the journal ${journal}, a resume, and a cancel`,
      turn([journal], "cut off", { journal: "lost", end: "cut off" }),
      journal === "lost" ? WITHOUT : UNPROVEN,
      [...STOP, "resume", "turn", "cancel"],
    ],
  ),
  ["a resume without a sandbox", [...turn(["lost"]), noSandbox()], WITHOUT, [...STOP, "resume"]],
  [
    "a resume that gets no answer, and a cancel",
    [...turn(["lost"]), noAssembly()],
    UNPROVEN,
    [...STOP, "resume", "turn", "cancel"],
  ],
  ["a resume without a sandbox or a journal", [...turn(["missing"]), noSandbox()], UNPROVEN, [...STOP, "resume"]],
];

// Why: the item goes on without a review that was ended, so a protected value that it met, or an agent that still works,
// would be passed over in silence. Only the run's own word lets it go on, so a new way to fail ends the round.
// The server skips no time any more once a turn outlived its workflow, so the rows that need that have their own.
for (const [title, rows] of [
  ["the end of a review's run", ROWS],
  ["the end of a review's run that waits for its limits", ENDLESS],
  ["the end of a review's run that was stopped", STOPPED],
] as const)
  describe(title, () => {
    let lab: Lab;
    beforeEach(async () => {
      lab = await Lab.open();
    });
    afterEach(() => lab.close());

    async function start(projectId: Parameters<typeof itemStart>[0]): Promise<WorkItemStart> {
      const itemId = checked("item-1", validateItemId);
      const usual = itemStart(projectId, itemId);
      const { implement, ship } = usual.stagePlans;
      const [task] = implement?.tasks ?? [];
      if (!(implement && ship && task)) expect.unreachable();
      const review = { gates: [], tasks: [{ ...task, taskId: checked(`review-${itemId}`, validateAssignmentId) }] };
      return {
        ...usual,
        observeWindowMs: 100,
        workDefinition: shippedType("ticket-with-review"),
        stagePlans: { implement, review: { ...review, timeLimitMs: rows === STOPPED ? 3_600_000 : LIMIT_MS }, ship },
      };
    }

    for (const [name, lines, end, steps = []] of rows)
      it(`${name}: ${end}`, async () => {
        const named = new Set(lines.map((line) => line.name));
        let previousRound: { plans: number; summaries: number; turns: number; runs: number } | undefined;
        const beforeRestart = standIn("pipeline.readRound.v1", (world) => async (input) => {
          previousRound ??= {
            plans: world.count("gate.planShip.v1"),
            summaries: world.count("context.recordSummary.v1"),
            turns: world.count("session.runTurn.v1"),
            runs: world.runs.size,
          };
          return item.readRound(world)(input);
        });
        const usual = [
          ...TABLE.filter(({ name }) => name !== "session.runTurn.v1" && name !== beforeRestart.name),
          beforeRestart,
          standIn("session.runTurn.v1", works),
        ];
        const table = [...usual.filter((line) => !named.has(line.name)), ...lines];
        await lab.ticket(
          table,
          async (ticket) => {
            // The merge then waits for nothing: the server skips no time once a turn outlived its workflow.
            ticket.world.ciPending = 0;
            ticket.world.passLimit = (runId) => ticket.delay(LIMIT_MS, runId);
            if (steps.length === 0) ticket.world.skipUntil = (event) => ticket.skipping(event);
            await ticket.start();
            let runId: RunId | undefined;
            for (const step of steps) {
              if (step === "turn") runId = await ticket.turnHeld();
              else if (step === "pause the item") expect(await ticket.skipping(ticket.command("pause"))).toBe(null);
              else if (step === "resume the item") expect(await ticket.command("resume")).toBe(null);
              else expect(await ticket.command(step, runId), step).toBe(null);
              // A run that is given up at its stop never comes to that state.
              if (step === "stop" && (end !== SHOWN || steps.includes("resume"))) await ticket.runIs("stopped");
            }
            if (end === IN_TIME || end === WITHOUT) {
              const approval = await ticket.skipping(ticket.asked());
              expect(ticket.world.answered(ticket.itemId)).toBe(end === IN_TIME ? "ask_owner" : undefined);
              if (rows === ENDLESS && !name.startsWith("context.recordSummary.v1"))
                expect(ticket.world.count("context.recordSummary.v1")).toBe(2);
              await ticket.resolve(approval, "approved");
              const { item: ended, edgeCounters } = await ticket.end();
              expect([ended.tag, edgeCounters[end]]).toStrictEqual(["closed", 1]);
            } else {
              expect(await ticket.skipping(ticket.world.roundStarted.next())).toBe(end);
              if (!previousRound) expect.unreachable("the round must read stored state before restarting");
              expect(previousRound.plans).toBe(0);
              if (name.endsWith(" failing")) expect(previousRound.summaries).toBe(1);
              await ticket.command("cancel");
              expect((await ticket.end()).item.tag).toBe("cancelled");
            }
            if (named.has("session.meterTurn.v1")) {
              const turns = previousRound?.turns ?? ticket.world.count("session.runTurn.v1");
              const runs = previousRound?.runs ?? ticket.world.runs.size;
              expect(turns).toBe(runs - 1);
            }
          },
          start,
        );
      });
  });
