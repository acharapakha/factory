import { describe, expect, it } from "bun:test";
import { workText } from "../apps/cli/src/status-text.ts";
import words from "../packages/contracts/src/words/en.json" with { type: "json" };
import { returnReason, roundRetryReason } from "../packages/contracts/src/words/index.ts";
import type { PreparationStep } from "../packages/features/session/src/activities/host/prepare.ts";
import { statusFacts } from "./apple-words.ts";

const now = Date.parse("2030-01-02T12:00:00Z");

describe("status text", () => {
  it("shows plan publication progress after the review passes", () => {
    const facts = statusFacts({
      status: "running",
      stage: "review",
      openApprovals: 0,
      waitsFor: { kind: "plan_publication", reason: "3:5:confirm_absent:fourth" },
    });
    const [current, next] = workText(facts, now).split("\n");
    expect(current).toBe("Plan review passed. 3 of 5 tickets created. Stopped at fourth.");
    expect(next).toContain("confirm-plan-ticket-absent.ts");
  });

  const ticketText = "That try reads a ticket's text from the tracker again, so it uses an edit made before then.";

  // Why: the owner can correct the ticket during the wait and has to know that the next try uses the correction.
  for (const reason of ["task_text_unsafe", "task_text_unusable"])
    it(`status says that the waiting retry uses an edit of the ticket after ${reason}`, () => {
      const endReason = roundRetryReason({ at: "2030-01-02T12:04:00.000Z", reason });
      const text = workText(statusFacts({ status: "running", endReason, openApprovals: 0 }), now);
      expect(text).toContain(`Next: the next try starts at 2030-01-02 12:04 UTC. ${ticketText}`);
    });

  it("status asks for the ticket and the tracker while the current text can't be read", () => {
    const endReason = roundRetryReason({ at: "2030-01-02T12:04:00.000Z", reason: "ticket_unread" });
    const text = workText(statusFacts({ status: "running", endReason, openApprovals: 0 }), now);
    expect(text).toContain("Check that the ticket is open, not too long and in a team that the project allows.");
    expect(text).toContain("Next: the next try starts at 2030-01-02 12:04 UTC.");
  });

  // Why: nothing goes on by itself here, so the owner needs the reason and both ways on, and no word of the refused text.
  it("status names why a refused task stands still", () => {
    const facts = statusFacts({ status: "paused", endReason: "task_text_unsafe", openApprovals: 0 });
    const text = workText(facts, now);
    expect(text).toStartWith("The work stands still. The factory refused the text of the task before its agent began");
    expect(text).toContain("(task_text_unsafe)");
    expect(text).toContain(" resume item\n");
    expect(text).toContain(ticketText);
    expect(text).not.toContain("the item's start");
    // An older reason says nothing about a pause of the owner.
    const paused = statusFacts({ status: "paused", endReason: "ci_failed", openApprovals: 0 });
    expect(workText(paused, now)).toStartWith("The work is paused.\n");
  });

  // Why: the owner would otherwise have to decode the code or read the runner's log to learn what the ticket waits for.
  for (const [check, words, step] of [
    ["engine_unavailable:network", "The container engine on the runner gave no usable answer", "network"],
    ["engine_unavailable:image", "The container engine on the runner gave no usable answer", "image"],
    ["host_busy:place", "All places on the runner are taken", "place"],
  ] as const)
    it(`status says in plain words that a run waits for its preparation after ${check}`, () => {
      const endReason = roundRetryReason({ at: "2030-01-02T12:04:00.000Z", reason: `preparation_failed:${check}` });
      const text = workText(statusFacts({ status: "running", endReason, openApprovals: 0 }), now);
      expect(text).toContain(words);
      expect(text).toContain(`The step: ${step}. (preparation_failed:${check})`);
      expect(text).toContain("Next: the next try starts at 2030-01-02 12:04 UTC.");
    });

  // Why: a code such as network_failed says nothing to the owner. Each check has a step, so each step has words.
  it("status says in plain words what each failed step of a preparation could not do", () => {
    const paused = (code: string) =>
      workText(statusFacts({ status: "paused", endReason: `preparation_failed:${code}`, openApprovals: 0 }), now);
    expect(paused("network_failed:network")).toContain("The runner could not create the sandbox's network.");
    expect(paused("start_failed:sandbox")).toContain("The agent's sandbox could not be created or started.");
    const known: Record<PreparationStep | "assembly" | "provision", string> = words.preparation.steps;
    for (const [step, what] of Object.entries(known)) expect(paused(`some_check:${step}`)).toContain(what);
    expect(paused("some_check:new_step")).toContain("The factory could not prepare the agent's run. The log");
  });

  // Why: nobody can correct a cause that the status doesn't name, and the runner's log has the rest.
  it("status names why an item stands still after failed preparations", () => {
    const facts = statusFacts({
      status: "paused",
      endReason: "preparation_failed:unexpected_earlier_work_eacces:earlier_work",
      openApprovals: 0,
    });
    const text = workText(facts, now);
    expect(text).toStartWith("The work stands still. The factory could not prepare the agent's run.");
    expect(text).toContain("The step: earlier work. (preparation_failed:unexpected_earlier_work_eacces:earlier_work)");
    expect(text).toContain("several times in a row");
    expect(text).toContain(" resume item\n");
  });

  it("status says that a provider's quota holds the ticket up, and when the wait for it was given up", () => {
    const waiting = (reason: string) =>
      workText(
        statusFacts({
          status: "running",
          stage: "implement",
          tasks: [{ state: "running", phase: "suspended" }],
          waitsFor: { kind: "provider", reason },
          openApprovals: 0,
        }),
        now,
      );
    expect(waiting("quota:2030-01-27T00:00:00.000Z")).toStartWith(
      "Waiting because no provider can take this step now: its quota or spending limit is used up. The next reported reset is at 2030-01-27 00:00 UTC.",
    );
    expect(waiting("quota")).not.toContain("reported reset");
    expect(waiting("outage")).toStartWith("Waiting until a provider can be used again.");
    const over = workText(
      statusFacts({ status: "paused", endReason: "preparation_failed:quota_wait_over", openApprovals: 0 }),
      now,
    );
    expect(over).toStartWith("The work stands still. The factory waited eight days for a provider");
    expect(over).not.toContain("several times in a row");
    expect(over).toContain(" resume item\n");
  });

  // Why: a stopped run needs both commands, even when another agent is still working.
  it("status puts a stopped run first and names the project in both commands", () => {
    const facts = statusFacts({
      status: "running",
      lastChange: "2030-01-02T11:55:00Z",
      stage: "implement",
      tasks: [
        { state: "running", phase: "in_turn" },
        { state: "unknown", phase: "stopped" },
      ],
      openApprovals: 0,
    });
    expect(workText({ ...facts, project: "project" }, now)).toBe(
      [
        "The agent's run on the change was stopped. It doesn't go on by itself.",
        "Next: somebody has to let it go on or end the item. If the agent hadn't finished this step, it starts the step again and its work so far is lost.",
        "  Let it go on: node apps/cli/src/main.ts --project project resume item",
        "  End the item now: node apps/cli/src/main.ts --project project cancel item --revision 1",
        "Last change: 2030-01-02 11:55 UTC, 5 min ago",
        "Pull request: None yet",
        "Item: item",
      ].join("\n"),
    );
  });

  // Why: an agent at work again looks like a first try, so the owner has to be told what went wrong.
  it("status says why an item went back while the agent repairs it", () => {
    const first = (endReason: string) =>
      workText(
        statusFacts({
          status: "running",
          stage: "implement",
          tasks: [{ state: "running", phase: "in_turn" }],
          openApprovals: 0,
          endReason,
        }),
        now,
      ).split("\n")[0];
    const plain = first("");
    for (const [code, said] of [
      [
        returnReason("queue_check", ["unit", "lint"]),
        "The change was taken out of the merge queue because a check failed there: unit, lint.",
      ],
      [returnReason("check", ["unit"]), "The change went back because a check failed on the pull request: unit."],
      [returnReason("check"), "The change went back because a check failed on the pull request: an unnamed check."],
      [
        returnReason("unnamed_check"),
        "The change went back because a check failed, but which one and where is unknown.",
      ],
      [
        returnReason("review", ["weaker_test", "new_code"]),
        "The reviewer sent the change back with this objection: it weakens a test, new_code.",
      ],
      [returnReason("review"), "The reviewer sent the change back with this objection: what it was is unknown."],
      [returnReason("person"), "A person read the change and sent it back."],
      [returnReason("program", ["checker"]), "The program checker sent the change back."],
      [returnReason("unknown"), "The change went back, and the reason is unknown."],
      ["returned:from_a_newer_server", "The change went back, and the reason is unknown."],
    ] as const)
      expect(first(code)).toBe(`Stage: implement. ${said} ${plain}`);
    expect(first(returnReason("round", ["base_clash:a.ts"]))).toMatch(
      /The work went back and began again for this reason: .*target branch.*\(base_clash:a\.ts\)\./,
    );
    const names = Array.from({ length: 30 }, (_, index) => `check-${index}`);
    const retry = roundRetryReason({ at: "2030-01-02T13:00:00.000Z", reason: returnReason("queue_check", names) });
    expect(first(retry)).toContain("a check failed there: check-0, check-1");
  });

  // Why: on an older server the deadline alone distinguishes waiting from a worker that may have stopped.
  it("status changes at the exact deadline even without a progress read", () => {
    const facts = statusFacts({ status: "running", waitUntil: "2030-01-02T12:00:00Z", openApprovals: 0 });
    const waiting = { ...facts, progress: {} };
    const lines = (at: number) => workText(waiting, at).split("\n").slice(0, 2);
    expect(lines(now - 1)).toStrictEqual([
      "Shipping: waiting for the checks or for the code host.",
      "Next: the change is merged when the checks are green. Nobody has to do anything now. If they are not green by 2030-01-02 12:00 UTC, nothing is merged and the item ends.",
    ]);
    expect(lines(now)).toStrictEqual([
      "The time to wait for the checks or for the code host was over at 2030-01-02 12:00 UTC. Nothing newer is recorded.",
      "Next: the item ends by itself. If it doesn't, somebody has to check that the factory's worker runs.",
    ]);
  });

  // Why: a finished brief waits for the owner. As a plain end of a step it would look as if the factory went on by itself.
  it("a ready research brief names the commands to read it and to choose", () => {
    const facts = statusFacts({
      status: "running",
      stage: "brief",
      tasks: [{ state: "done", phase: "completed" }],
      openApprovals: 0,
    });
    expect(workText(facts, now).split("\n").slice(0, 4)).toStrictEqual([
      "The research brief is ready.",
      "Next: somebody has to read it in the terminal and choose a direction there, or decline.",
      "  Read it: node apps/cli/src/main.ts result item",
      "  Choose: node apps/cli/src/main.ts direction item <number|decline>",
    ]);
  });

  // Why: an answer alone does not continue a stopped run, and an ended item has nothing left to answer.
  it("a question of the writer comes first, with the way to continue a stopped run", () => {
    const facts = statusFacts({
      status: "running",
      stage: "implement",
      waitsFor: { kind: "resume" },
      tasks: [{ state: "running", phase: "stopped" }],
      openApprovals: 0,
    });
    expect(
      workText({ ...facts, openQuestion: true }, now)
        .split("\n")
        .slice(0, 4),
    ).toStrictEqual([
      "The writer has a question for you. The run is stopped.",
      "Next: somebody has to read it and answer.",
      "  Read and answer it: node apps/cli/src/main.ts talk item",
      "  Let it go on: node apps/cli/src/main.ts resume item",
    ]);
    const ended = statusFacts({ status: "delivered", openApprovals: 0 });
    expect(workText({ ...ended, openQuestion: true }, now)).toMatch(/^Delivered\./);
  });
});
