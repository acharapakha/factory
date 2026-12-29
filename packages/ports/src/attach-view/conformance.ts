// The attach-view conformance suite. A connector's test file calls `attachViewConformance` with a
// factory that builds the connector around the suite's synthetic authority and supplies real
// terminals (PTYs); every case goes through the port and the terminal's screen, nothing else.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import { afterEach, describe, expect, test } from "bun:test";
import { closeSync, openSync } from "node:fs";
import {
  type AttachView,
  type AttachViewError,
  type AttachViewResult,
  VIEW_LOADING_LABEL,
  VIEW_ROW_LIMIT,
  VIEW_ROW_WIDTH,
  type ViewAuthority,
  type ViewerEnd,
  type ViewerTerminal,
  type ViewHandle,
} from "./index.ts";

/** The target type the suite starts views for. */
export interface SyntheticTarget {
  readonly run: string;
}

/** The grant type the suite opens viewers with. Only the suite's authority decides whether one is live. */
export interface SyntheticGrant {
  readonly id: string;
  readonly run: string;
}

/** A real terminal the suite watches: what it shows, and a way to type into it. */
export interface ConformanceTerminal {
  /** Open for reading and writing, at least {@link VIEW_ROW_WIDTH} + 20 columns wide. */
  readonly terminal: ViewerTerminal;
  /** The text the terminal shows now, one line per screen row. */
  screen(): Promise<string>;
  /** Writes `bytes` into the terminal as if a person typed them. */
  type(bytes: string): Promise<void>;
  dispose(): Promise<void>;
}

/** A connector built around the suite's authority. Its grant renewal must run at least once a second. */
export interface ConformanceView {
  readonly view: AttachView<SyntheticTarget, SyntheticGrant>;
  /** A fresh terminal; the suite disposes of it. */
  readonly terminal: () => Promise<ConformanceTerminal>;
  /** Stops whatever the connector still runs. */
  readonly dispose: () => Promise<void>;
}

/** How long the suite waits for a screen or a viewer to change. */
const WAIT_MS = 5000;
/** How long the suite watches for something that must not happen. */
const SETTLE_MS = 400;
/** A value that must never show: unique and easy to search for. */
const CANARY = "conformance-canary-4d2b8e";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function value<T>(result: AttachViewResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: AttachViewResult<T>): AttachViewError {
  if (result.ok) expect.unreachable("expected a failure, got success");
  return result.error;
}

/** Waits until the screen satisfies `ready`, and returns it. */
async function screenUntil(terminal: ConformanceTerminal, ready: (screen: string) => boolean, what: string) {
  const deadline = Date.now() + WAIT_MS;
  let screen = await terminal.screen();
  while (!ready(screen)) {
    if (Date.now() > deadline) expect.unreachable(`the terminal never showed ${what}; it shows:\n${screen}`);
    await sleep(50);
    screen = await terminal.screen();
  }
  return screen;
}

/** How `ended` settles within the wait, or `pending`. */
async function endOf(ended: Promise<ViewerEnd>, ms = WAIT_MS): Promise<ViewerEnd | "pending"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Promise<"pending">((resolve) => {
    timer = setTimeout(() => resolve("pending"), ms);
  });
  try {
    return await Promise.race([ended, pending]);
  } finally {
    clearTimeout(timer);
  }
}

/** Registers the suite under `label`. `open` builds a fresh connector around the given authority for each case. */
export function attachViewConformance(
  label: string,
  open: (authority: ViewAuthority<SyntheticTarget, SyntheticGrant>) => Promise<ConformanceView>,
): void {
  describe(`attach-view conformance: ${label}`, () => {
    let cleanups: (() => Promise<void>)[] = [];
    afterEach(async () => {
      for (const cleanup of cleanups.reverse()) await cleanup();
      cleanups = [];
    });

    /** A fresh connector, its synthetic authority, and helpers that clean up after the case. */
    const fresh = async () => {
      const live = new Map<string, string>();
      const stalled = new Set<string>();
      const failing = new Set<string>();
      let serial = 0;
      const authority: ViewAuthority<SyntheticTarget, SyntheticGrant> = {
        check: async (grant, target) => {
          if (failing.has(grant.id)) throw new Error("the authority is unreachable");
          if (stalled.has(grant.id)) return new Promise<boolean>(() => {});
          return live.get(grant.id) === target.run && grant.run === target.run;
        },
      };
      const opened = await open(authority);
      cleanups.push(opened.dispose);
      const { view } = opened;
      return {
        view,
        grant: (run: string): SyntheticGrant => {
          serial += 1;
          const made = { id: `grant-${serial}`, run };
          live.set(made.id, run);
          return made;
        },
        stall: (grant: SyntheticGrant) => stalled.add(grant.id),
        revoke: (grant: SyntheticGrant): void => {
          live.delete(grant.id);
        },
        fail: (grant: SyntheticGrant): void => {
          failing.add(grant.id);
        },
        start: async (run: string): Promise<ViewHandle> => {
          const handle = value(await view.start({ run }));
          cleanups.push(() => view.stop(handle));
          return handle;
        },
        terminal: async (): Promise<ConformanceTerminal> => {
          const terminal = await opened.terminal();
          cleanups.push(terminal.dispose);
          return terminal;
        },
      };
    };

    // Why: registries and the host read what a connector declares; every viewer is read-only and feeds no worker.
    test("capabilities name the port, read-only viewing and no worker input", async () => {
      const { view } = await fresh();
      const capabilities = view.capabilities();
      expect(capabilities.port).toBe("attach-view");
      expect(capabilities.readOnly).toBe(true);
      expect(capabilities.workerInput).toBe(false);
      expect(capabilities.connector).toMatch(/^[a-z][a-z0-9-]*$/);
    });

    // Why: health is how the host learns, before a run, that it can start a viewer here.
    test("a fresh connector is healthy", async () => {
      const { view } = await fresh();
      expect(await view.health()).toStrictEqual({ status: "ok" });
    });

    // Why: the owner must see the run's state, including rows from before they opened, and never an empty shell.
    test("an open viewer shows the loading label, then every row, before and after it opened", async () => {
      const { view, grant, start, terminal } = await fresh();
      const empty = await start("run-a");
      const watching = await terminal();
      value(await view.open(empty, grant("run-a"), watching.terminal));
      await screenUntil(watching, (screen) => screen.includes(VIEW_LOADING_LABEL), "the loading label");

      await screenUntil(watching, (screen) => screen.includes("Waiting for first turn"), "the waiting label");
      const handle = await start("run-b");
      value(view.append(handle, { phase: "row-before-open" }));
      const second = await terminal();
      value(await view.open(handle, grant("run-b"), second.terminal));
      value(view.append(handle, { phase: "row-after-open" }));
      const screen = await screenUntil(
        second,
        (text) => text.includes("row-before-open") && text.includes("row-after-open"),
        "both rows",
      );
      expect(!screen.includes(VIEW_LOADING_LABEL), "the loading label stays after the first row").toBeTruthy();
    });

    // Why: watching needs a live, run-scoped grant; a missing, revoked, foreign or unverifiable one shows nothing.
    test("open without a live grant for the view is denied and shows nothing", async () => {
      const { view, grant, revoke, fail, start, terminal } = await fresh();
      const handle = await start("run-a");
      value(view.append(handle, { phase: `secret-row-${CANARY}` }));
      const watching = await terminal();
      const revoked = grant("run-a");
      revoke(revoked);
      const unreachable = grant("run-a");
      fail(unreachable);
      const refused = [{ id: "never-granted", run: "run-a" }, revoked, grant("run-b"), unreachable];
      for (const attempt of refused)
        expect(failure(await view.open(handle, attempt, watching.terminal))).toStrictEqual({ kind: "denied" });
      await sleep(SETTLE_MS);
      const screen = await watching.screen();
      expect(
        !screen.includes(CANARY) && !screen.includes(VIEW_LOADING_LABEL),
        `a refused open showed:\n${screen}`,
      ).toBeTruthy();
    });

    // Why: access ends when the grant does; a revoked grant must not keep a viewer open.
    test("revoking the grant closes an open viewer", async () => {
      const { view, grant, revoke, start, terminal } = await fresh();
      const handle = await start("run-a");
      value(view.append(handle, { phase: "revocable-row" }));
      const watching = await terminal();
      const access = grant("run-a");
      const viewer = value(await view.open(handle, access, watching.terminal));
      await screenUntil(watching, (screen) => screen.includes("revocable-row"), "the row");
      revoke(access);
      expect(await endOf(viewer.ended)).toBe("revoked");
      await screenUntil(watching, (screen) => !screen.includes("revocable-row"), "the row gone");
    });

    // Why: paste, the command prompt, session switching, mouse and plain keys must leave the viewer read-only.
    test("keys typed into a viewer reach nothing and change nothing", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      value(view.append(handle, { phase: "before-keys" }));
      const watching = await terminal();
      const viewer = value(await view.open(handle, grant("run-a"), watching.terminal));
      await screenUntil(watching, (screen) => screen.includes("before-keys"), "the first row");
      const hostile = [
        `${CANARY}\r`,
        `\x1b[200~${CANARY}\x1b[201~`,
        `\x02:${CANARY}\r`,
        "\x02]",
        "\x02=",
        "\x02s",
        "\x02w",
        "\x02(",
        "\x02)",
        "\x02D",
        "\x02c",
        "\x02%",
        "\x1b[<0;5;5M\x1b[<0;5;5m",
        `\x1b]52;c;${Buffer.from(CANARY).toString("base64")}\x07`,
      ];
      for (const keys of hostile) await watching.type(keys);
      value(view.append(handle, { phase: "after-keys" }));
      await screenUntil(watching, (screen) => screen.includes("after-keys"), "the later row");
      await sleep(SETTLE_MS);
      const screen = await watching.screen();
      expect(!screen.includes(CANARY), `typed keys showed up:\n${screen}`).toBeTruthy();
      expect(screen.includes("before-keys"), `typed keys changed the view:\n${screen}`).toBeTruthy();
      expect(await endOf(viewer.ended, 0)).toBe("pending");
    });

    // Why: failed and stalled renewals cannot turn a temporary grant into permanent access.
    test("an error or timeout on renewal closes the viewer", async () => {
      const { view, grant, start, terminal, fail, stall } = await fresh();
      const handle = await start("run-a");
      const check = async (interrupt: (access: SyntheticGrant) => void) => {
        const access = grant("run-a");
        const watching = await terminal();
        const viewer = value(await view.open(handle, access, watching.terminal));
        interrupt(access);
        expect(await endOf(viewer.ended)).toBe("revoked");
      };
      await Promise.all([check(fail), check(stall)]);
    });

    // Why: untrusted values must never become terminal commands or turn the viewer into a transcript.
    test("only bounded, printable metadata reaches a terminal", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      const watching = await terminal();
      value(await view.open(handle, grant("run-a"), watching.terminal));
      for (const row of [
        {},
        { phase: "bad\x1b]52;c;clip\x07" },
        { model: "a\rb" },
        { tool: "a\u009bb" },
        { status: "raw text" },
        { phase: "ok", body: CANARY },
        { sequence: -1 },
        { elapsedMs: Number.NaN },
        { counters: { bad: -1 } },
        {
          get phase(): string {
            throw new Error("unsafe getter");
          },
        },
      ])
        expect(failure(view.append(handle, row))).toStrictEqual({ kind: "invalid_row" });
      value(view.append(handle, { tool: null, counters: { done: 2 } }));
      const id = "w".repeat(90);
      value(view.append(handle, { role: id, model: id, phase: id, tool: CANARY }));
      const screen = await screenUntil(watching, (text) => text.includes("wwww"), "the long row");
      expect(screen).toMatch(/Unknown tool.*done=2/);
      expect(screen.split("\n").find((line) => line.includes("wwww"))?.length).toBe(VIEW_ROW_WIDTH);
      expect(!screen.includes(CANARY)).toBeTruthy();
    });

    // Why: a slow renderer must not stall a producer or silently miss updates.
    test("overflow marks the gap and keeps the latest row", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      for (let sequence = 0; sequence <= VIEW_ROW_LIMIT; sequence++)
        value(view.append(handle, { sequence, phase: "burst" }));
      const watching = await terminal();
      value(await view.open(handle, grant("run-a"), watching.terminal));
      const screen = await screenUntil(watching, (text) => text.includes(String(VIEW_ROW_LIMIT)), "the latest row");
      expect(screen).toMatch(/updates dropped/i);
    });

    // Why: each run's viewer is its own; a viewer of one run must never show another run's rows.
    test("a viewer shows only its own view", async () => {
      const { view, grant, start, terminal } = await fresh();
      const first = await start("run-a");
      const second = await start("run-b");
      value(view.append(first, { phase: "only-run-a" }));
      value(view.append(second, { phase: "only-run-b" }));
      const watching = await terminal();
      const access = grant("run-a");

      value(await view.open(first, access, watching.terminal));
      await screenUntil(watching, (screen) => screen.includes("only-run-a"), "its own row");
      await sleep(SETTLE_MS);
      expect(!(await watching.screen()).includes("only-run-b"), "a viewer showed another run's row").toBeTruthy();
    });

    // Why: the host closes viewers on detach and expiry, sometimes twice; the second close must be harmless.
    test("close ends the viewer once, and closing again is harmless", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      value(view.append(handle, { phase: "closable-row" }));
      const watching = await terminal();
      const viewer = value(await view.open(handle, grant("run-a"), watching.terminal));
      await screenUntil(watching, (screen) => screen.includes("closable-row"), "the row");
      await Promise.all([view.close(viewer), view.close(viewer)]);
      expect(await endOf(viewer.ended)).toBe("closed");
      await view.close(viewer);
      await screenUntil(watching, (screen) => !screen.includes("closable-row"), "the row gone");
    });

    // Why: run end stops the view; every viewer must end with it, and the handle must not work afterwards.
    test("stop ends every viewer and the view, and stopping again is harmless", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      value(view.append(handle, { phase: "before-stop" }));
      const one = await terminal();
      const two = await terminal();
      const first = value(await view.open(handle, grant("run-a"), one.terminal));
      const second = value(await view.open(handle, grant("run-a"), two.terminal));
      await screenUntil(two, (screen) => screen.includes("before-stop"), "the row");
      let firstEnd: ViewerEnd | undefined;
      void first.ended.then((reason) => {
        firstEnd = reason;
      });
      const stopping = view.stop(handle);
      await view.stop(handle);
      expect(firstEnd, "a concurrent stop returned with a live viewer").toBe("stopped");
      await stopping;
      expect(await endOf(second.ended)).toBe("stopped");
      await view.stop(handle);
      await view.close(first);
      expect(failure(view.append(handle, { phase: "late" }))).toStrictEqual({ kind: "unknown_view" });
      expect(failure(await view.open(handle, grant("run-a"), one.terminal))).toStrictEqual({ kind: "unknown_view" });
    });

    // Why: inputs cross a trust boundary at run time; a wrong type, a non-terminal or a forged handle fails closed.
    test("bad rows, terminals and handles are refused", async () => {
      const { view, grant, start, terminal } = await fresh();
      const handle = await start("run-a");
      const watching = await terminal();
      const access = grant("run-a");
      const raw: unknown = CANARY;
      // @ts-expect-error: a caller without types can pass anything.
      expect(failure(view.append(handle, raw))).toStrictEqual({ kind: "invalid_row" });

      const devNull = openSync("/dev/null", "r+");
      try {
        const refused = [
          { fd: devNull, term: watching.terminal.term },
          { fd: -1, term: watching.terminal.term },
          { fd: 1.5, term: watching.terminal.term },
          { fd: watching.terminal.fd, term: "screen; touch pwned" },
          { fd: watching.terminal.fd, term: "" },
        ];
        for (const bad of refused)
          expect(failure(await view.open(handle, access, bad)).kind, JSON.stringify(bad)).toBe("invalid_terminal");
      } finally {
        closeSync(devNull);
      }

      const forged: ViewHandle = { id: handle.id };
      expect(failure(view.append(forged, { phase: "row" }))).toStrictEqual({ kind: "unknown_view" });
      expect(failure(await view.open(forged, access, watching.terminal))).toStrictEqual({ kind: "unknown_view" });
      await view.stop(forged);
      await view.close({ ended: Promise.resolve("closed") });
      value(view.append(handle, { phase: "still-works" }));
    });
  });
}
