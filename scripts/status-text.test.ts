import { describe, expect, it } from "bun:test";
import { workText } from "../apps/cli/src/status-text.ts";
import { statusFacts } from "./apple-words.ts";

const now = Date.parse("2030-01-02T12:00:00Z");

describe("status text", () => {
  it("keeps activity and an older report visible until the agent hands back the turn", () => {
    const first = (phase: string, activeAt: string, line?: string) => {
      const facts = statusFacts({
        status: "running",
        stage: "implement",
        tasks: [{ state: "running", phase }],
        openApprovals: 0,
      });
      const { tasks } = facts.work;
      const run = tasks.variant === "known" && tasks.items[0]?.run;
      if (!run) expect.unreachable();
      const reports = [{ runId: run.runId, at: "2030-01-02T11:10:00Z", activeAt, ...(line && { line }) }];
      return workText({ ...facts, reports }, now).split("\n")[0];
    };
    const line = "Progress: reading files | 40% | 5 min";
    expect(first("in_turn", "2030-01-02T11:59:59Z", line)).toContain(
      "reading files, 40 % done, about 5 more minutes (said 50 min ago)",
    );
    expect(first("in_turn", "2030-01-02T11:59:59Z")).toContain("last active less than a minute ago");
    expect(first("in_turn", "2030-01-02T11:10:00Z")).toContain("last active 50 min ago");
    expect(first("finishing", "2030-01-02T11:59:59Z", line)).toBe(
      "The factory is collecting the result of the change.",
    );
  });

  it("names the merge queue while the host is processing a queued change", () => {
    const facts = statusFacts({
      status: "running",
      stage: "ship",
      waitsFor: { kind: "checks", reason: "in_merge_queue" },
      openApprovals: 0,
    });
    expect(workText(facts, now).split("\n")[0]).toBe("Waiting in the merge queue.");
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
