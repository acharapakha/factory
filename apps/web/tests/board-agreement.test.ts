import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { activeTicketKeys, isQueueCurrent, queueOf } from "../src/page/view.ts";

type Priority = "urgent" | "high" | "medium" | "low" | "none";
type DepState = "open" | "closed" | "cancelled" | "unknown";

interface FixtureTicket {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly state: "unstarted" | "started";
  readonly priority: Priority;
  readonly createdAt: string;
  readonly ready: boolean;
  readonly dependsOn: readonly { readonly key: string; readonly state: DepState }[];
}

interface ExpectedBlocker {
  readonly key: string;
  readonly shown: boolean;
  readonly state: string;
  readonly says: string;
}

interface ExpectedReady {
  readonly key: string;
  readonly state: string;
  readonly url: string | null;
  readonly done: number;
  readonly holdsUp: readonly string[];
}

interface ExpectedWaiting {
  readonly key: string;
  readonly state: string;
  readonly url: string | null;
  readonly done: number;
  readonly circle: readonly string[];
  readonly holdsUp: readonly string[];
  readonly blockers: readonly ExpectedBlocker[];
}

interface BoardCase {
  readonly name: string;
  readonly source: string;
  readonly now: string;
  readonly answerAt: string;
  readonly boardFresh: boolean;
  readonly queueFailure: { readonly at: string; readonly reason: string } | null;
  readonly complete: boolean;
  readonly boardItems: readonly { readonly key: string; readonly status: string }[];
  readonly tickets: readonly FixtureTicket[];
  readonly expected: {
    readonly current: boolean;
    readonly complete: boolean;
    readonly inProgress: number;
    readonly ready: readonly ExpectedReady[];
    readonly waiting: readonly ExpectedWaiting[];
  };
}

const FIXTURE_PATH = join(
  import.meta.dirname,
  "../../apple/FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json",
);

const parsed: { readonly cases: readonly BoardCase[] } = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as {
  readonly cases: readonly BoardCase[];
};

// Why: the native Apple board and the web board must run their real production evaluators on identical
// wire-shaped inputs and agree on readiness, active work, blockers, circles, stale readings, and URLs.
test("web production queue rules agree with shared board-cases.json", () => {
  assert.ok(parsed.cases.length >= 8);

  for (const c of parsed.cases) {
    const now = Date.parse(c.now);
    const current = isQueueCurrent({
      fresh: c.boardFresh,
      failed: false,
      answerAt: c.answerAt,
      hasFailure: c.queueFailure !== null,
      now,
    });
    assert.equal(current, c.expected.current, `${c.name}: current`);

    const active = activeTicketKeys(c.boardItems.map(({ key, status }) => ({ status: { status }, ticket: { key } })));

    const list = {
      tickets: c.tickets.map((t) => ({ ...t, dependsOn: [...t.dependsOn] })),
      complete: c.complete,
      backlog: { count: 0, complete: true },
    };
    assert.equal(list.complete, c.expected.complete, `${c.name}: complete`);

    const view = queueOf(list, c.source, { active, current });

    assert.equal(view.inProgress, c.expected.inProgress, `${c.name}: inProgress`);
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
        blockers: card.blockers.map((b) => ({
          key: b.key,
          shown: b.shown,
          state: b.state,
          says: b.says,
        })),
      })),
      c.expected.waiting,
      `${c.name}: waiting cards`,
    );
  }
});
