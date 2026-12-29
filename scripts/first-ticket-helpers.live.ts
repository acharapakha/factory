// The first-ticket machine with a project that can delegate. Only the local tracker, code host and Claude answer.
// Build sandbox-base:local first. FIRST_TICKET_HELPERS selects one of the proofs.
import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepare, startLogins } from "../deploy/local/factory.ts";
import { type Program, supervise } from "../deploy/local/supervisor.ts";
import type { Helpers } from "../packages/connectors/runtime-claude/tests/acting-claude.ts";
import { run } from "./factory-up-home.ts";
import {
  assertNoSecrets,
  codeOf,
  inRepository,
  isPublished,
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
  restart: ["two helpers deliver one change despite worker deaths during helper two and closing", 420_000],
  scope: ["a foreign edit is discarded and a report without a commit reaches the writer", 280_000],
  timeout: ["the helper deadline ends a silent agent and the writer delivers the earlier work", 280_000],
  cancel: ["cancelling during helper two leaves the same host free for an ordinary ticket", 420_000],
  limit: ["asking for five helpers returns the limit and the writer delivers alone", 280_000],
};
if (!(!chosen || Object.hasOwn(cases, chosen))) expect.unreachable(chosen);
for (const scenario of Object.keys(cases) as Scenario[]) {
  if (chosen && chosen !== scenario) continue;
  const [shows, timeout] = cases[scenario];
  test(shows, () => prove(scenario), timeout);
}

async function prove(scenario: Scenario) {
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
  onTestFinished(async () => {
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
  expect(await Promise.race([ready.promise, ended]), output.slice(-20).join("\n")).toBe(undefined);
  void ended.then((why) => {
    stopped = why;
  });
  const key = readFileSync(join(at.runner, "key"), "utf8");
  const factory = ownersTerminal(user, env.FACTORY_PORT, token, output);
  const check = () => {
    if (stopped) expect.unreachable(`The factory ended: ${stopped}`);
    if (existsSync(faults)) expect.unreachable(readFileSync(faults, "utf8"));
  };
  /** A cancelled ticket keeps its place until its last turn is cleaned up. `after` names the one that may still do so. */
  const start = (identifier: string, after?: string) =>
    // The worker frees such a place in a round that it makes once a minute.
    until(`start of ${identifier}`, after ? 180_000 : 60_000, async () => {
      check();
      const { code, text } = await factory(["start", identifier, "--json"]);
      if (code !== 0 && after && text.includes(`"open_item:${after}"`)) return;
      expect(code, text).toBe(0);
      return /item-[0-9a-f]{64}/.exec(text)?.[0] ?? expect.unreachable(text);
    });
  let item = await start(ticket.identifier);
  const wait = (step: string, within = 240_000) =>
    until(step, within, () => {
      check();
      return existsSync(file(`${step}.ready`)) || undefined;
    });
  for (const step of stops) {
    await wait(step);
    const before = starts;
    if (!worker) expect.unreachable();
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
      const published = isPublished(outside, item);
      const { code, text } = await factory(["status", item, "--json"]);
      if (code !== 0) return;
      const { status, waitingApprovals } = JSON.parse(text);
      if (wanted === "approval" && published && waitingApprovals?.length) {
        expect(waitingApprovals.length, text).toBe(1);
        return String(waitingApprovals[0]);
      }
      if (status === wanted) return wanted;
      if (["failed", "cancelled", "closed"].includes(status)) expect.unreachable(text);
      return undefined;
    });
  const writes = (): string[] => (existsSync(file("remote.json")) ? JSON.parse(read("remote.json")).writes : []);
  const kinds = () => writes().map((line) => line.split(" ")[0]);
  if (scenario === "timeout") {
    await wait("second");
    // A one-minute limit, plus time to tear down the helper and start the closing run.
    await wait("closing", 120_000);
  }
  if (scenario === "cancel") {
    await wait("second");
    const cancelled = await factory(["cancel", item]);
    expect(cancelled.code, cancelled.text).toBe(0);
    await status("cancelled");
    expect(writes()).toStrictEqual([]);
    // The same program with ordinary work, unlike that of the first helper.
    home.updateClaude("2.1.356", { new_text: "Hello, moon", message: "Say hello to the moon" });
    item = await start(other.identifier, item);
  }

  const approval = await status("approval");
  const both = scenario === "replay" || scenario === "restart";
  const split = scenario !== "cancel" && scenario !== "limit";
  const expected = ["writer", "helper 1", "helper 2"];
  if (scenario === "scope") expected.push("helper 3");
  if (split) expected.push("closing");
  if (scenario === "limit")
    expect(JSON.parse(read("refusal"))).toMatchObject({
      refusal: { reason: "helper_limit", limit: 4 },
    });
  const change = await factory(["diff", approval, "--json"]);
  expect(change.code, change.text).toBe(0);
  const diff = JSON.parse(change.text);
  if (split) {
    // There is only one provider on this machine. It wrote the change and can't independently review it.
    const shown = await factory(["approve", approval, "--full", "--unless-critical"], codeOf(home.secret));
    expect(shown.code, shown.text).not.toBe(0);
    expect(shown.text).toMatch(/MAKE A CRITICAL CHANGE.*missing_review:/s);
    const outcomes = JSON.parse(read("outcomes"));
    expect(outcomes.headRevision).toBe(diff.commit);
    expect(outcomes.parts.length).toBe(scenario === "scope" ? 3 : 2);
    const [first, second, third] = outcomes.parts;
    expect(first).toMatchObject({ outcome: "done", report: "Changed greeting.txt." });
    expect(second.outcome).toBe(both ? "done" : scenario === "scope" ? "out_of_scope" : "time_up");
    expect(diff.commit).toBe(both ? second.headRevision : first.headRevision);
    if (both)
      if (second.report !== "Changed farewell.txt.") expect.unreachable();
      else expect([second.headRevision, second.report]).toStrictEqual([undefined, undefined]);
    if (scenario === "scope") {
      expect(third).toMatchObject({ outcome: "done", report: "The wording is clear." });
      if (third.headRevision !== undefined) expect.unreachable();
    }
  } else {
    // One writer's change is reviewed as always. The reviewer of the stand-in objects.
    const shown = await factory(["approve", approval, "--full", "--unless-critical"], codeOf(home.secret));
    expect(shown.code, shown.text).not.toBe(0);
    expect(shown.text).toMatch(/MAKE A CRITICAL CHANGE.*review_objection:/s);
  }
  // The pull request is open for everybody to read. The merge alone waits for the owner.
  expect(kinds(), "only the merge waits for approval").toStrictEqual(["push", "open"]);
  const approved = await factory(["approve", approval], codeOf(home.secret));
  expect(approved.code, approved.text).toBe(0);
  await status("closed");
  // The writer that works alone and the reviewer follow the writer that asked, or both helpers' cancelled ticket.
  const all = split ? expected.length : scenario === "limit" ? 3 : 5;
  expect(readFileSync(turns, "utf8")).toBe("turn\n".repeat(all));
  expect(read("agents").trim().split("\n")).toStrictEqual(scenario === "limit" ? ["writer", "alone"] : expected);
  expect(output.filter((line) => line.startsWith("worker was stopped by SIGKILL")).length).toBe(stops.length);
  expect(kinds()).toStrictEqual(["push", "open", "merge"]);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", file("repository.git"), ...args], { encoding: "utf8" }).trim();
  expect(git("rev-parse", "main^2")).toBe(diff.commit);
  expect(git("rev-list", "--count", "main^1..main^2")).toBe(both ? "2" : "1");
  expect(git("show", "main:greeting.txt")).toBe(scenario === "cancel" ? "Hello, moon" : "Hello, world");
  expect(git("show", "main:farewell.txt")).toBe(both ? "Goodbye" : "Bye");
  if (both)
    expect((await factory(["status", item])).text).toMatch(/^Tokens: 60 new input, 4,000 cached input, 80 output/m);
  stop.abort();
  expect(await ended).toBe("stopped");
  assertNoSecrets(home, [token, issued.token, issued.boardToken], [key], output);
}
