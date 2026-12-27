import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { type Blocker, evaluateQueue, type QueueState } from "../src/page/view.ts";

type QueueInput = Parameters<typeof evaluateQueue>[0];
type WireList = NonNullable<NonNullable<QueueInput["answer"]>["list"]>;

interface BoardCase {
  readonly name: string;
  readonly source: string;
  readonly now: string;
  readonly answerAt: string;
  readonly boardFresh: boolean;
  readonly queueFailed?: boolean;
  readonly queueFailure: NonNullable<QueueInput["failure"]> | null;
  readonly complete: boolean;
  readonly backlog?: WireList["backlog"];
  readonly tickets: WireList["tickets"];
  readonly expected: {
    readonly current: boolean;
    readonly complete: boolean;
    readonly backlogText?: string;
    readonly inProgress: number;
    /** Tickets under way at which somebody should look. */
    readonly startedLooks?: readonly string[];
    readonly ready: readonly {
      readonly key: string;
      readonly state: QueueState;
      readonly url: string | null;
      readonly done: number;
      readonly holdsUp: readonly string[];
    }[];
    readonly waiting: readonly {
      readonly key: string;
      readonly state: QueueState;
      readonly url: string | null;
      readonly done: number;
      readonly circle: readonly string[];
      readonly holdsUp: readonly string[];
      readonly blockers: readonly Pick<Blocker, "key" | "shown" | "state" | "says">[];
    }[];
  };
}

const FIXTURE_PATH = join(
  import.meta.dirname,
  "../../apple/FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json",
);

const parsed = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as {
  readonly cases: readonly BoardCase[];
  readonly malformed: readonly BoardCase[];
};

// Why: the native Apple board and the web board must run their real production evaluators on identical
// wire-shaped inputs and agree on displayed readiness, active work, blockers, circles, stale/failed states, and URLs.
test("web production queue display agrees with shared board-cases.json", async (t) => {
  const client = createClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" });
  let response: QueueInput;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ projectId: "proj-1", asking: false, ...response }, { headers: { "Cache-Control": "no-store" } }),
  );
  assert.ok(parsed.cases.length >= 11 && parsed.malformed.length > 0);

  for (const c of [...parsed.cases, ...parsed.malformed]) {
    response = {
      source: c.source,
      ...(c.queueFailure !== null && { failure: c.queueFailure }),
      answer: {
        at: c.answerAt,
        list: {
          tickets: c.tickets,
          complete: c.complete,
          backlog: c.backlog ?? { count: 0, complete: true },
        },
      },
    };
    const valid = parsed.cases.includes(c);
    if (valid) {
      for (const ticket of c.tickets) {
        assert.equal(
          ticket.ready,
          ticket.dependsOn.every(({ state }) => state === "closed"),
          c.name,
        );
        assert.equal(new URL(ticket.url).origin, "https://linear.app", c.name);
      }
    }
    const view = evaluateQueue(valid ? await client.getTicketQueue({ refresh: "when_old" }) : response, {
      boardFresh: c.boardFresh,
      readAt: Date.parse(c.now),
      failed: c.queueFailed ?? false,
      now: Date.parse(c.now),
    });
    assert.ok(view, `${c.name}: expected queue display`);
    assert.equal(view.current, c.expected.current, `${c.name}: current`);
    assert.equal(view.complete, c.expected.complete, `${c.name}: complete`);
    assert.equal(view.countSuffix, c.expected.complete ? "" : "+", `${c.name}: countSuffix`);
    assert.equal(view.backlogText, c.expected.backlogText ?? "none", `${c.name}: backlogText`);
    assert.equal(view.inProgress, c.expected.inProgress, `${c.name}: inProgress`);
    assert.deepEqual(
      view.startedIssues.filter(({ state }) => state === "look").map(({ key }) => key),
      c.expected.startedLooks ?? [],
      `${c.name}: started tickets to look at`,
    );
    assert.deepEqual(
      view.ready.map((card) => ({
        key: card.key,
        state: card.state,
        url: card.url ?? null,
        done: card.done,
        holdsUp: [...card.holdsUp],
      })),
      c.expected.ready,
      `${c.name}: ready cards`,
    );
    assert.deepEqual(
      view.waiting.map((card) => ({
        key: card.key,
        state: card.state,
        url: card.url ?? null,
        done: card.done,
        circle: [...card.circle],
        holdsUp: [...card.holdsUp],
        blockers: card.blockers.map(({ key, shown, state, says }) => ({ key, shown, state, says })),
      })),
      c.expected.waiting,
      `${c.name}: waiting cards`,
    );
  }
});
