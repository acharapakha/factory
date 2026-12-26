import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { queueOf } from "../src/page/view.ts";

type Priority = "urgent" | "high" | "medium" | "low" | "none";
type DepState = "open" | "closed" | "cancelled" | "unknown";

interface FixtureTicket {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly state: "unstarted" | "started";
  readonly priority: Priority;
  readonly createdAt: string;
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
  readonly current: boolean;
  readonly active: readonly string[];
  readonly tickets: readonly FixtureTicket[];
  readonly expected: {
    readonly orderedKeys: readonly string[];
    readonly inProgress: number;
    readonly ready: readonly ExpectedReady[];
    readonly waiting: readonly ExpectedWaiting[];
  };
}

const PRIORITY_RANK: Readonly<Record<Priority, number>> = {
  urgent: 1,
  high: 2,
  medium: 3,
  low: 4,
  none: 5,
};

const FIXTURE_PATH = join(
  import.meta.dirname,
  "../../apple/FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json",
);

const parsed: { readonly cases: readonly BoardCase[] } = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as {
  readonly cases: readonly BoardCase[];
};

// Why: the native Apple board and the web board must agree on every queue rule (priority and age order,
// readiness, unknown/cancelled dependencies, circles, active work, and stale readings).
test("web queue-view agrees with shared board-cases.json", () => {
  assert.ok(parsed.cases.length >= 5);

  for (const c of parsed.cases) {
    const sorted = c.tickets.toSorted(
      (a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
    assert.deepEqual(
      sorted.map((t) => t.key),
      c.expected.orderedKeys,
      `${c.name}: priority then age order`,
    );

    const list = {
      tickets: sorted.map((t) => ({
        ...t,
        ready: t.dependsOn.every((dep) => dep.state === "closed"),
        dependsOn: [...t.dependsOn],
      })),
      complete: true,
      backlog: { count: 0, complete: true },
    };

    const view = queueOf(list, c.source, {
      active: new Set(c.active),
      current: c.current,
    });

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
