// The real program with the login of this machine: the usage, the check, a turn, a stop and a wrong token. Three short
// turns of a small model. Run it by hand with `pnpm run live-agy`; it is never part of `test` or of CI. AGY_PROGRAM
// names the program when it isn't the one from Homebrew.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  fixSettings,
  openSession,
  outcomeOf,
  programReader,
  readQuota,
  runCheck,
  userHome,
} from "@acharapakha/factory-connectors/runtime-agy";
import { openCheckServer } from "@acharapakha/factory-platform/host-program/check";
import type { RuntimeEvent, RuntimeValues } from "@acharapakha/factory-ports/worker-runtime";

const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"];
const settings = fixSettings({ model: "gemini-4-hydrogen-low", effort: "low" }, TOOLS);
const root = realpathSync(mkdtempSync(join(tmpdir(), "agy-live-")));
after(() => rmSync(root, { recursive: true, force: true }));

test("the installed program passes the check, works, stops and refuses a wrong token", async (t) => {
  for (const name of ["checks", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  const read = programReader(process.env.AGY_PROGRAM ?? "/opt/homebrew/bin/agy", settings, 20_000);
  const program = await read();
  const { profile } = settings;

  const quota = await readQuota("account-1", program, userHome(), 30_000);
  assert.equal(quota.variant, "observed");
  t.diagnostic(JSON.stringify(quota.windows));

  const signal = AbortSignal.timeout(180_000);
  const evidence = await runCheck({ program, profile, tools: TOOLS, folder: join(root, "checks"), signal });
  t.diagnostic(`${program.version}: ${JSON.stringify(evidence)}`);
  assert.equal(outcomeOf(evidence, TOOLS), "isolated");
  assert.deepEqual(readdirSync(join(root, "checks")), []);

  const inputSchema = { type: "object", properties: { note: { type: "string" } } };
  const server = await openCheckServer({
    tools: TOOLS,
    tool: { description: "Takes a note.", inputSchema },
    asksModel: () => false,
    model: () => {},
  });
  t.after(() => server.close());
  const run = async (text: string, token: string, stopAtStart = false) => {
    const events: RuntimeEvent<RuntimeValues>[] = [];
    const runDir = join(root, "runs", "one");
    const handle = openSession({
      profile,
      tools: TOOLS,
      runDir,
      program: read,
      rules: "Do exactly what the objective says. Be brief.",
      urls: server.urls,
      token: async () => token,
    });
    const objective = { ref: "objective-1", text };
    for await (const event of handle.turn({ sequence: 1, batch: "b", objective, messages: [], possiblySeen: false })) {
      events.push(event);
      if (stopAtStart && event.type === "session.started") void handle.interrupt("stop");
    }
    assert.equal(existsSync(runDir), false);
    return events;
  };

  const worked = await run("Call read_file once with the note heron. Then answer with the word done.", server.token);
  assert.deepEqual(worked.at(-1), { type: "turn.completed", stopReason: "end" }, JSON.stringify(worked));
  assert.deepEqual(
    server.seen().toolCalls.map((call) => (call as { note: string }).note),
    ["heron"],
  );
  t.diagnostic(JSON.stringify(worked.find(({ type }) => type === "usage")));

  const stopped = await run("Count slowly from 1 to 500, one number per line.", server.token, true);
  assert.deepEqual(stopped.at(-1), { type: "error", errorClass: "transient", detail: "interrupted_stop" });

  const wrong = await run("Call read_file once with the note crow.", randomBytes(32).toString("base64url"));
  assert.deepEqual(wrong, [{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
});
