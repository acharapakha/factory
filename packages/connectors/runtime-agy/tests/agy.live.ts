// The real program with the login of this machine: the usage, the check, a turn, a stop and a wrong token. Three short
// turns of a small model. Run it by hand, once for each new
// version of the program before a release, with `pnpm run live-agy`; it is never part of `test` or of CI. AGY_PROGRAM
// names the program when it isn't the one from Homebrew.

import { afterAll, expect, onTestFinished, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgyValues,
  agyRuntime,
  fixSettings,
  outcomeOf,
  programReader,
  readQuota,
  runCheck,
  userHome,
} from "@acharapakha/factory-connectors/runtime-agy";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
import { openCheckServer } from "@acharapakha/factory-platform/host-program/check";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";

const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"];
const PROFILE = { model: "gemini-4-hydrogen-low", effort: "low" };
const root = realpathSync(mkdtempSync(join(tmpdir(), "agy-live-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("the installed program passes the check, works, stops and refuses a wrong token", async () => {
  for (const name of ["checks", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  const program = process.env.AGY_PROGRAM ?? "/opt/homebrew/bin/agy";

  // Before the check, so that a used-up plan is seen before it costs anything.
  const installed = await programReader(program, fixSettings(PROFILE, TOOLS), 20_000)();
  const quota = await readQuota("account-1", installed, userHome(), 30_000);
  if (quota.variant !== "observed") expect.unreachable();
  console.info(JSON.stringify(quota.windows.map(({ kind, remaining }) => ({ kind, remaining }))));

  let token = "";
  const runtime = agyRuntime({
    program,
    profile: PROFILE,
    tools: TOOLS,
    runToken: async () => token,
  });
  const evidence = await runCheck({
    program: installed,
    profile: PROFILE,
    tools: TOOLS,
    folder: join(root, "checks"),
    signal: AbortSignal.timeout(180_000),
  });
  expect(outcomeOf(evidence, TOOLS), JSON.stringify(evidence.routeResults)).toBe("isolated");
  expect(readdirSync(join(root, "checks"))).toStrictEqual([]);
  // The program can update itself during the check. The result would then be for another one.
  const now = await programReader(program, fixSettings(PROFILE, TOOLS), 20_000)();
  expect([now.version, now.digest]).toStrictEqual([installed.version, installed.digest]);

  const inputSchema = { type: "object", properties: { note: { type: "string" } } };
  const server = await openCheckServer({
    tools: TOOLS,
    tool: { description: "Takes a note.", inputSchema },
    asksModel: () => false,
    model: () => {},
  });
  onTestFinished(() => server.close());
  const run = async (text: string, given: string, stopAtStart = false) => {
    token = given;
    const events: RuntimeEvent<AgyValues>[] = [];
    const runDir = join(root, "runs", "one");
    const handle = await runtime.start({
      project: "project-1" as ProjectId,
      assignment: "assignment-1" as AssignmentId,
      fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
      assembly: "assembly-1",
      workspace: { kind: "clone", path: "/workspace" },
      runDir,
      prompt: "Do exactly what the objective says. Be brief.",
      gatewayUrl: server.urls.factory,
      workspaceToolsUrl: server.urls.sandbox,
      profile: PROFILE,
      ceiling: "ceiling-1",
    });
    const objective = { ref: "objective-1", text };
    for await (const event of handle.turn({ sequence: 1, batch: "b", objective, messages: [], possiblySeen: false })) {
      events.push(event);
      if (stopAtStart && event.type === "session.started") void handle.interrupt("stop");
    }
    expect(existsSync(runDir)).toBe(false);
    return events;
  };

  const worked = await run("Call read_file once with the note heron. Then answer with the word done.", server.token);
  expect(worked.at(-1), worked.map(({ type }) => type).join()).toStrictEqual({
    type: "turn.completed",
    stopReason: "end",
  });
  expect(server.seen().toolCalls.map((call) => (call as { note: string }).note)).toStrictEqual(["heron"]);
  console.info(JSON.stringify(worked.find(({ type }) => type === "usage")));

  const stopped = await run("Count slowly from 1 to 500, one number per line.", server.token, true);
  expect(stopped.at(-1)).toStrictEqual({ type: "error", errorClass: "transient", detail: "interrupted_stop" });

  const wrong = await run("Call read_file once with the note crow.", randomBytes(32).toString("base64url"));
  expect(wrong).toStrictEqual([{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
});
