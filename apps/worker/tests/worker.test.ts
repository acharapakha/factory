import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateChoice } from "../src/bindings/database.ts";
import { runControl } from "../src/bindings/service.ts";
import { startWorker } from "../src/bindings/start.ts";

const P1 = "11111111-aaaa-4111-8111-111111111111";

async function runWorker(env: NodeJS.ProcessEnv) {
  const lines: string[] = [];
  let started = false;
  const status = await startWorker(
    env,
    (line) => lines.push(line),
    async () => {
      started = true;
    },
  );
  return { status, stderr: lines.join("\n"), started };
}

async function refused(env: NodeJS.ProcessEnv, reason: RegExp) {
  const out = await runWorker(env);
  expect(out.status).toBe(1);
  expect(out.started).toBe(false);
  expect(out.stderr).toMatch(reason);
}

// Why: work that begins after the last look of an update is interrupted by its stop.
it("holds new turns and merges only from the start of an idle update", () => {
  const data = mkdtempSync(join(tmpdir(), "update-choice-"));
  try {
    const { waiting, begun } = updateChoice(data);
    expect([waiting(), begun()]).toEqual([false, false]);
    for (const [state, choice, held] of [
      ["waiting", "once-idle", [true, false]],
      ["due", "once-idle", [true, true]],
      ["updating", "once-idle", [true, true]],
      ["updating", "now", [false, false]],
      ["failed", undefined, [false, false]],
    ] as const) {
      writeFileSync(join(data, "new-version.json"), JSON.stringify({ state, choice }));
      expect([waiting(), begun()]).toEqual([...held]);
    }
    writeFileSync(join(data, "new-version.json"), "{");
    expect(waiting).toThrow(/Cannot read/);
    expect(begun()).toBe(false);
  } finally {
    rmSync(data, { recursive: true });
  }
});

describe("apps/worker process startup", () => {
  // Shared namespace mode is deferred and must fail closed before connecting.
  it("refuses shared namespace mode at startup", async () => {
    await refused({ FACTORY_PROJECTS: P1, FACTORY_NAMESPACE_MODE: "shared" }, /shared.*not supported/i);
  });

  // The switch that kills a process at a chosen point must never pass into a real one.
  it("refuses the test switch for faults", async () => {
    for (const NODE_ENV of ["production", "test"]) {
      await refused(
        { FACTORY_PROJECTS: P1, FACTORY_FAULTS: "commit-turn.before-commit", NODE_ENV },
        /FACTORY_FAULTS is a test switch/,
      );
    }
  });

  it("refuses missing, several or invalid projects at startup", async () => {
    for (const [projects, reason] of [
      ["", /FACTORY_PROJECTS/],
      [`${P1},${P1}`, /exactly one project/],
      ["../escape", /invalid projectId/i],
    ] as const) {
      await refused({ FACTORY_PROJECTS: projects }, reason);
    }
  });

  // Under another name than the runner's, scheduling would send runs to a machine that never answers.
  it("refuses to start without the name of its machine", async () => {
    await refused(
      { FACTORY_PROJECTS: P1, FACTORY_WORKFLOW_BUILD: "build", FACTORY_INSTANCE_ID: "local" },
      /Set FACTORY_HOST_ID/,
    );
  });

  const own = {
    FACTORY_PROJECTS: P1,
    FACTORY_WORKFLOW_BUILD: "build",
    FACTORY_INSTANCE_ID: "local",
    FACTORY_HOST_ID: "host",
    FACTORY_DATA_ROOT: "/nowhere",
    FACTORY_SANDBOX_IMAGE: "image",
    FACTORY_SCANNER: "/nowhere/scanner",
    FACTORY_ACCOUNT_FILE: "/nowhere/account",
    FACTORY_RUNNER_URL: "http://127.0.0.1:1",
  };

  it("only a real start publishes its build and starts delivery and recovery", async () => {
    for (const held of [true, false]) {
      const events: string[] = [];
      const status = await startWorker(
        {
          ...own,
          PGHOST: "local",
          PGDATABASE: "db",
          FACTORY_SECRETS_ROOT: "/private",
          ...(held && { FACTORY_HAND_BACK_TRIAL: "1" }),
        },
        expect.unreachable,
        async (config) => {
          await runControl(
            config,
            [],
            async () => {
              events.push("publish");
            },
            async () => {
              events.push("serve");
            },
            async (_, options, ready) => {
              events.push(options.held ? "held" : "poll");
              await ready?.();
            },
            (line) => events.push(line),
          );
        },
      );
      expect(status).toBe(0);
      const ready = `Worker ready for ${P1}`;
      expect(events).toEqual(held ? ["held", ready] : ["poll", "publish", ready, "serve"]);
    }
  });

  it("requires an absolute account file before opening the database", async () => {
    for (const FACTORY_ACCOUNT_FILE of ["", "relative"]) {
      await refused({ ...own, FACTORY_ACCOUNT_FILE }, /FACTORY_ACCOUNT_FILE/);
    }
  });

  it("refuses to let programs approve for another project, or where a code is needed", async () => {
    const other = "22222222-aaaa-4222-8222-222222222222";
    for (const [settings, reason] of [
      [{ FACTORY_REVIEW_APPROVAL: other, FACTORY_APPROVAL_CODE: "false" }, /FACTORY_REVIEW_APPROVAL must be false or/],
      [{ FACTORY_REVIEW_APPROVAL: P1 }, /needs FACTORY_APPROVAL_CODE=false/],
      [{ FACTORY_PASSTHROUGH: "true", FACTORY_APPROVAL_CODE: "false" }, /FACTORY_PASSTHROUGH must be false or/],
      [{ FACTORY_PASSTHROUGH: other, FACTORY_APPROVAL_CODE: "false" }, /FACTORY_PASSTHROUGH must be false or/],
      [{ FACTORY_PASSTHROUGH: P1 }, /needs FACTORY_APPROVAL_CODE=false/],
      [{ FACTORY_PASSTHROUGH: P1, FACTORY_APPROVAL_CODE: "true" }, /needs FACTORY_APPROVAL_CODE=false/],
    ] as const) {
      await refused({ ...own, ...settings }, reason);
    }
    const allowed = await runWorker({
      ...own,
      PGHOST: "local",
      PGDATABASE: "db",
      FACTORY_SECRETS_ROOT: "/private",
      FACTORY_PASSTHROUGH: P1,
      FACTORY_APPROVAL_CODE: "false",
    });
    expect(allowed.status).toBe(0);
    expect(allowed.started).toBe(true);
    expect(allowed.stderr).toBe("");
  });
});
