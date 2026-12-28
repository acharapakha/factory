// The first-ticket machine with a project that can delegate. Only the local tracker, code host and Claude answer.
// Build sandbox-base:local first. FIRST_TICKET_HELPERS selects one of the proofs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { prepare, startLogins } from "../deploy/local/factory.ts";
import { type Program, supervise } from "../deploy/local/supervisor.ts";
import type { Helpers } from "../packages/connectors/runtime-claude/tests/acting-claude.ts";
import { run } from "./factory-up-home.ts";
import {
  assertNoSecrets,
  codeOf,
  inRepository,
  machine,
  ownersTerminal,
  repository,
  testPrograms,
  until,
} from "./first-ticket-machine.ts";

type Scenario = Helpers["scenario"];
// biome-ignore lint/suspicious/noUndeclaredEnvVars: The CI matrix chooses a live proof.
const chosen = process.env.FIRST_TICKET_HELPERS;

/** What each proof shows, and the longest that it may take. */
const cases: Record<Scenario, [shows: string, timeout: number]> = {
  replay: ["losing the worker's replies after the request and second seal repeats no work", 840_000],
  restart: ["two helpers at once, then a third, deliver despite worker deaths in helper two and closing", 420_000],
  scope: ["a foreign edit is discarded and a report without a commit reaches the writer", 280_000],
  timeout: ["the helper deadline ends a silent agent and the writer delivers the earlier work", 280_000],
  cancel: ["cancelling during helper two leaves the same host free for an ordinary ticket", 420_000],
  limit: ["asking for five helpers returns the limit and the writer delivers alone", 280_000],
};
assert.ok(!chosen || Object.hasOwn(cases, chosen), chosen);
for (const scenario of Object.keys(cases) as Scenario[]) {
  if (chosen && chosen !== scenario) continue;
  const [shows, timeout] = cases[scenario];
  test(shows, { timeout }, (t) => prove(t, scenario));
}

async function prove(t: TestContext, scenario: Scenario) {
  const home = await machine("ticket_with_review", scenario);
  const { at, env, outside, user, ticket, token, turns, faults } = home;
  const file = (name: string) => join(outside, name);
  const read = (name: string) => readFileSync(file(name), "utf8");
  const stops = scenario === "replay" ? ["requested", "sealed"] : scenario === "restart" ? ["second", "closing"] : [];
  for (const stop of stops) writeFileSync(file(stop), "");
  if (scenario === "timeout") writeFileSync(file("timeout"), "");
  const other = { ...ticket, identifier: "EX-2", title: "Another greeting" };
  writeFileSync(file("tickets.json"), JSON.stringify([ticket, other]));
  writeFileSync(turns, ""); // The first-ticket proof alone kills the runner on the first turn.
  const stack = (command: string) =>
    run(inRepository("deploy/local/stack.sh"), [command], { cwd: repository, env, maxBuffer: 1e8 });
  const output: string[] = [];
  let starts = 0;
  let stopped: string | undefined;
  let worker: number | undefined;
  const report = (line: string) => {
    output.push(line);
    if (line.includes("It stays off, and everything else goes on.")) stopped ??= line;
    if (line.startsWith("[worker] Worker ready ")) starts++;
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: As in the first-ticket proof.
    if (process.env.FIRST_TICKET_LOG) console.error(line);
  };
  const stop = new AbortController();
  let ended: Promise<string> | undefined;
  t.after(async () => {
    stop.abort();
    await ended;
    await stack("reset");
  });
  await stack("up");
  prepare(at, home.stack);
  const issued = await startLogins(at, env, report);
  const isolated = { ...env, FACTORY_ALLOWED_HOSTS: "" };
  const programs = testPrograms({ ...home, issued, env: isolated }).map((program): Program => {
    const { name, command } = program;
    if (name !== "worker") return program;
    return {
      ...program,
      command: [command[0], "--import", inRepository("scripts/first-ticket-helpers.ts"), ...command.slice(1)],
      // Keep the runner and its live turn up when the control worker dies.
      ...(name === "worker" && stops.length && { aside: "The worker must restart." }),
    };
  });
  const ready = Promise.withResolvers<void>();
  ended = supervise({
    programs,
    report,
    signal: stop.signal,
    againAfterMs: stops.map(() => 1000),
    running(all) {
      worker = all.find(({ name }) => name === "worker")?.pid;
    },
    onReady(without, off) {
      if (without || off.includes("worker")) ready.reject(new Error("Incomplete start"));
      else ready.resolve();
    },
  }).then(
    () => "stopped",
    (error: Error) => error.message,
  );
  assert.equal(await Promise.race([ready.promise, ended]), undefined, output.slice(-20).join("\n"));
  void ended.then((why) => {
    stopped = why;
  });
  const key = readFileSync(join(at.runner, "key"), "utf8");
  const factory = ownersTerminal(user, env.FACTORY_PORT, token, output);
  const check = () => {
    if (stopped) assert.fail(`The factory ended: ${stopped}`);
    if (existsSync(faults)) assert.fail(readFileSync(faults, "utf8"));
  };
  /** A cancelled ticket keeps its place until its last turn is cleaned up. `after` names the one that may still do so. */
  const start = (identifier: string, after?: string) =>
    // The worker frees such a place in a round that it makes once a minute.
    until(`start of ${identifier}`, after ? 180_000 : 60_000, async () => {
      check();
      const { code, text } = await factory(["start", identifier, "--json"]);
      if (code !== 0 && after && text.includes(`"open_item:${after}"`)) return;
      assert.equal(code, 0, text);
      return /item-[0-9a-f]{64}/.exec(text)?.[0] ?? assert.fail(text);
    });
  const parallel = scenario === "restart";
  if (parallel) {
    const limit = await factory(["admission", "manual", "--max-open", "2"]);
    assert.equal(limit.code, 0, limit.text);
  }
  let item = await start(ticket.identifier);
  const wait = (step: string, within = 240_000) =>
    until(step, within, () => {
      check();
      return existsSync(file(`${step}.ready`)) || undefined;
    });
  for (const step of stops) {
    await wait(step);
    const before = starts;
    assert.ok(worker);
    process.kill(worker, "SIGKILL");
    await until(`restart after ${step}`, 180_000, () => {
      check();
      return starts > before || undefined;
    });
    rmSync(file(step));
  }
  const status = (wanted: "cancelled" | "closed" | "approval") =>
    until(wanted, 300_000, async () => {
      check();
      const { code, text } = await factory(["status", item, "--json"]);
      if (code !== 0) return;
      const { status, waitingApprovals } = JSON.parse(text);
      if (wanted === "approval" && waitingApprovals?.length) {
        assert.equal(waitingApprovals.length, 1, text);
        return String(waitingApprovals[0]);
      }
      if (status === wanted) return wanted;
      assert.ok(!["failed", "cancelled", "closed"].includes(status), text);
      return undefined;
    });
  const writes = (): string[] => (existsSync(file("remote.json")) ? JSON.parse(read("remote.json")).writes : []);
  if (scenario === "timeout") {
    await wait("second");
    // A one-minute limit, plus time to tear down the helper and start the closing run.
    await wait("closing", 120_000);
  }
  if (scenario === "cancel") {
    await wait("second");
    const cancelled = await factory(["cancel", item]);
    assert.equal(cancelled.code, 0, cancelled.text);
    await status("cancelled");
    assert.deepEqual(writes(), []);
    // The same program with ordinary work, unlike that of the first helper.
    home.updateClaude("2.1.356", { new_text: "Hello, moon", message: "Say hello to the moon" });
    item = await start(other.identifier, item);
  }

  const approval = await status("approval");
  const both = scenario === "replay" || parallel;
  const split = scenario !== "cancel" && scenario !== "limit";
  const expected = ["writer", "helper 1", "helper 2"];
  if (scenario === "scope" || parallel) expected.push("helper 3");
  if (split) expected.push("closing");
  if (scenario === "limit")
    assert.partialDeepStrictEqual(JSON.parse(read("refusal")), {
      refusal: { reason: "helper_limit", limit: 4 },
    });
  const change = await factory(["diff", approval, "--json"]);
  assert.equal(change.code, 0, change.text);
  const diff = JSON.parse(change.text);
  if (split) {
    // There is only one provider on this machine. It wrote the change and can't independently review it.
    const shown = await factory(["approve", approval, "--full", "--unless-critical"], codeOf(home.secret));
    assert.notEqual(shown.code, 0, shown.text);
    assert.match(shown.text, /MAKE A CRITICAL CHANGE.*missing_review:/s);
    const outcomes = JSON.parse(read("outcomes"));
    assert.equal(outcomes.headRevision, diff.commit);
    assert.equal(outcomes.parts.length, scenario === "scope" || parallel ? 3 : 2);
    const [first, second, third] = outcomes.parts;
    assert.partialDeepStrictEqual(first, { outcome: "done", report: "Changed greeting.txt." });
    assert.equal(second.outcome, both ? "done" : scenario === "scope" ? "out_of_scope" : "time_up");
    if (parallel) assert.ok(![first.headRevision, second.headRevision].includes(diff.commit));
    else assert.equal(diff.commit, both ? second.headRevision : first.headRevision);
    if (both) assert.equal(second.report, "Changed farewell.txt.");
    else assert.deepEqual([second.headRevision, second.report], [undefined, undefined]);
    if (scenario === "scope" || parallel) {
      assert.partialDeepStrictEqual(third, { outcome: "done", report: "The wording is clear." });
      assert.equal(third.headRevision, undefined);
    }
  } else {
    // One writer's change is reviewed as always. The reviewer of the stand-in objects.
    const shown = await factory(["approve", approval, "--full", "--unless-critical"], codeOf(home.secret));
    assert.notEqual(shown.code, 0, shown.text);
    assert.match(shown.text, /MAKE A CRITICAL CHANGE.*review_objection:/s);
  }
  assert.deepEqual(writes(), [], "a write before approval");
  const approved = await factory(["approve", approval], codeOf(home.secret));
  assert.equal(approved.code, 0, approved.text);
  await status("closed");
  // The writer that works alone and the reviewer follow the writer that asked, or both helpers' cancelled ticket.
  const all = split ? expected.length : scenario === "limit" ? 3 : 5;
  assert.equal(readFileSync(turns, "utf8"), "turn\n".repeat(all));
  const agents = read("agents").trim().split("\n");
  if (parallel) agents.splice(1, 2, ...agents.slice(1, 3).sort());
  assert.deepEqual(agents, scenario === "limit" ? ["writer", "alone"] : expected);
  assert.equal(output.filter((line) => line.startsWith("worker was stopped by SIGKILL")).length, stops.length);
  assert.deepEqual(
    writes().map((line) => line.split(" ")[0]),
    ["push", "open", "merge"],
  );
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", file("repository.git"), ...args], { encoding: "utf8" }).trim();
  assert.equal(git("rev-parse", "main^2"), diff.commit);
  assert.equal(git("rev-list", "--count", "main^1..main^2"), scenario === "replay" ? "2" : "1");
  assert.equal(git("show", "main:greeting.txt"), scenario === "cancel" ? "Hello, moon" : "Hello, world");
  assert.equal(git("show", "main:farewell.txt"), both ? "Goodbye" : "Bye");
  if (both)
    assert.match(
      (await factory(["status", item])).text,
      parallel
        ? /^Tokens: 75 new input, 5,000 cached input, 100 output/m
        : /^Tokens: 60 new input, 4,000 cached input, 80 output/m,
    );
  stop.abort();
  assert.equal(await ended, "stopped");
  assertNoSecrets(home, [token, issued.token, issued.boardToken], [key], output);
}
