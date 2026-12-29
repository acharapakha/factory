// One ticket from its start to the merge, through all programs as `pnpm factory:up` plans them. PostgreSQL, Temporal,
// the containers and the approval code are real. The model, the code host and the tracker are stand-ins.
// Run with node --test scripts/first-ticket.live.ts after building sandbox-base:local. It needs Docker and python3.

import { expect, onTestFinished, test } from "bun:test";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { moveBranch, SETTLE_TIME_MS } from "../apps/worker/tests/stand-ins/code-host.ts";
import { plan, prepare, startLogins } from "../deploy/local/factory.ts";
import { type Program, supervise } from "../deploy/local/supervisor.ts";
import { blockers, waitForUpdate } from "../deploy/local/update.ts";
import "../packages/testkit/src/leftovers.ts";
import {
  assertNoSecrets,
  codeOf,
  machine,
  OWNERS_NOTE,
  ownersTerminal,
  repo,
  testPrograms,
  until,
} from "./first-ticket-machine.ts";

const run = promisify(execFile);

/** When the worker is killed. After the push is the hardest moment: it went out, and nothing here knows. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof runs directly.
const moment = process.env.FIRST_TICKET_WORKER_DIES ?? "after the push";
/**
 * With one of the moments a second agent reads the change before the owner is asked. It is the one with a join, because
 * only there does the owner approve another commit than the one that was read. The rest stays the same.
 */
const reviewed = moment === "during the join";

// Why: every part is tested alone. Only this shows that what one program writes is what the next one reads, that the
// owner's three steps are enough for a merge, and that a killed program costs neither the work nor a second push.
test("a ticket is worked on, sent back, corrected, approved and merged once, though the runner and the worker are killed", async () => {
  const { user, at, env, outside, turns, tokens, faults, secret, facts, stack, project, token } = await machine(
    reviewed ? "ticket_with_review" : "ticket_without_validation",
  );
  const logins = [token];
  const output: string[] = [];
  const report = (line: string) => {
    output.push(line);
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof runs directly.
    if (process.env.FIRST_TICKET_LOG) console.error(`${new Date().toISOString()} ${line}`);
  };
  const started = new Set<string>();
  /** The runner's key of each start. */
  const keys: string[] = [];
  const [local, ...rest] = plan(at, stack, facts, env, { stackRuns: false, token: "", boardToken: "" });
  if (!local) expect.unreachable();
  const shell = async (program: Program, command: readonly string[]) => {
    const [file = "", ...args] = command;
    const { stdout, stderr } = await run(file, args, { cwd: program.cwd, env: program.env, maxBuffer: 1e8 });
    output.push(stdout, stderr);
  };
  onTestFinished(() => shell(local, [local.command[0], "reset"]));
  // With their times these two lines divide what comes before the first program.
  report("The home is ready");
  await shell(local, local.command);
  report("The stack runs");

  expect(rest.map(({ name }) => name)).toStrictEqual([
    "database migration",
    "project setup",
    "API",
    "board",
    "proxy",
    "worker",
    "runner",
  ]);
  /** What `pnpm factory:up` does with the plan. Gives the process IDs once everything is ready. */
  async function start(update?: "partial" | "full") {
    prepare(at, stack);
    keys.push(readFileSync(join(at.runner, "key"), "utf8"));
    const issued = await startLogins(at, env, report);
    logins.push(issued.token, issued.boardToken);
    const programs = testPrograms({ at, stack, facts, env, outside, issued, update });
    const stop = new AbortController();
    const ready = Promise.withResolvers<void>();
    const pids = new Map<string, number>();
    const ended = supervise({
      programs,
      signal: stop.signal,
      report,
      onReady: () => ready.resolve(),
      running: (all) => {
        for (const { name, pid } of all) {
          pids.set(name, pid);
          started.add(name);
        }
      },
    }).then(
      () => "stopped",
      (error: Error) => error.message,
    );
    onTestFinished(async () => {
      stop.abort();
      await ended;
    });
    const early = await Promise.race([ready.promise, ended]);
    expect(early, output.slice(-40).join("\n")).toBe(undefined);
    return {
      ended,
      kill: (name: string) => process.kill(pids.get(name) ?? expect.unreachable(name), "SIGKILL"),
      stop: () => {
        stop.abort();
        return ended;
      },
    };
  }

  const factory = ownersTerminal(user, env.FACTORY_PORT, token, output);
  const writes = (): string[] => {
    const remote = join(outside, "remote.json");
    return existsSync(remote) ? JSON.parse(readFileSync(remote, "utf8")).writes : [];
  };
  const kinds = () => writes().map((line) => line.split(" ")[0]);

  // An upgrade from a version without a gate starts with an empty policy table.
  const gate = async () => {
    const { code, text } = await factory(["admission", "status", "--json"]);
    expect(code, text).toBe(0);
    return JSON.parse(text);
  };
  const projects = [project.projectId];
  const inspect = () => blockers(at, stack, projects);
  const partial = await start("partial");
  if ((await gate()).draining !== true) expect.unreachable();
  expect(await partial.stop()).toBe("stopped");
  await waitForUpdate(undefined, projects, inspect, 0);
  const first = await start("full");
  if ((await gate()).draining !== false) expect.unreachable();
  const intake = await factory(["start", "EX-1", "--json"]);
  const itemId = /item-[0-9a-f]{64}/.exec(intake.text)?.[0];
  if (!itemId) expect.unreachable(intake.text);
  const statusNow = async () => {
    const { code, text } = await factory(["status", itemId, "--json"]);
    return code === 0 ? JSON.parse(text) : undefined;
  };
  /** Waits for a state of the item, and gives up at once when the item or the factory has ended. */
  const item = (what: string, within: number, factoryEnds: Promise<string>, is: (text: string) => boolean) => {
    let over: string | undefined;
    let last = "";
    void factoryEnds.then((why) => {
      over = why;
    });
    return until(what, within, async () => {
      if (over !== undefined) throw new Error(`the factory ended: ${over}`);
      const status = await statusNow();
      const text = JSON.stringify(status);
      if (text !== last) report(`status: ${text}`);
      last = text;
      if (status && is(text)) return status;
      if (/"(failed|cancelled)"/.test(text)) throw new Error(`the item ended: ${text}`);
      return undefined;
    }).catch((error: Error) => {
      // What each program said last, since the reason is seldom in the one that waits.
      const said = [...started].flatMap((name) => output.filter((line) => line.startsWith(`[${name}]`)).slice(-5));
      error.message += `\nstatus: ${last}\nwrites: ${writes().join(", ") || "none"}\nagent: ${existsSync(faults) ? readFileSync(faults, "utf8") : "no fault"}\n${said.join("\n")}`;
      throw error;
    });
  };

  await until("the first turn", 180_000, () => (existsSync(turns) ? true : undefined));
  first.kill("runner");
  expect(await first.ended).toMatch(/^runner was stopped by SIGKILL/);

  const dying = join(outside, "worker-dies");
  const died = async ({ ended }: { ended: Promise<string> }) => {
    expect(await ended).toMatch(/^worker was stopped by SIGKILL/);
    expect(existsSync(dying), "the worker did not die where it should").toBe(false);
  };
  // The change is published before anybody approves, so all moments but the join come before the first request.
  if (!reviewed) writeFileSync(dying, moment);
  let now = await start();
  if (!reviewed) {
    await died(now);
    now = await start();
  }
  const approvalIn = (text: string) => /"waitingApprovals":\["([^"]+)"/.exec(text)?.[1];
  /** The run of the review that each request came with. */
  const reviews: string[] = [];
  const request = async (what: string, published: string[], other?: string) => {
    // A write that never left is sent again only when it can't land any more: once the code host's settle time is over.
    // The request to publish waits for a moment, too, until the fixed rule answers it.
    await item(`the pull request before ${what}`, 900_000, now.ended, () => kinds().length >= published.length);
    const waiting = await item(what, 900_000, now.ended, (text) => ![undefined, other].includes(approvalIn(text)));
    expect(kinds(), "only the merge waits for the approval").toStrictEqual(published);
    const { text: told } = await factory(["status", itemId]);
    if (reviewed) {
      // What the reviewer answered is there in time, and its objection doesn't keep the request from the owner.
      const review = { variant: "answered", answer: "ask_owner", summary: "It changes the greeting." };
      expect(waiting.review).toMatchObject(review);
      expect(told).toMatch(/unsure: "Is this the wanted greeting\?" in "greeting\.txt"/);
      if (!told.includes(`\n  For commit: ${waiting.review.headRevision}\n`)) expect.unreachable(told);
      reviews.push(waiting.review.runId);
    } else expect(told).not.toMatch(/Review/);
    return approvalIn(JSON.stringify(waiting)) ?? "";
  };
  const firstId = await request("the first approval request", ["push", "open"]);
  // The update must leave this build running. The owner can still send back and approve while drained.
  const owner = { baseUrl: `http://127.0.0.1:${env.FACTORY_PORT}`, token };
  await expect(waitForUpdate(undefined, projects, inspect, 0)).rejects.toThrow(/approvals/);
  await expect(waitForUpdate(owner, projects, inspect, 0)).rejects.toThrow(new RegExp(itemId));
  if ((await gate()).draining !== true) expect.unreachable();
  // Were every real change critical, nobody could ever approve for the owner. A reviewer's objection is for them alone.
  const firstCard = await factory(["approve", firstId, "--full"]);
  const objection = /MAKE A CRITICAL CHANGE.*review_objection: The reviewer asks you to look at this change\./s;
  expect(firstCard.text, firstCard.text).toMatch(reviewed ? objection : /No fixed rule calls this change critical/);
  const back = await factory(["send-back", firstId, OWNERS_NOTE]);
  expect(back.code, back.text).toBe(0);
  // The next run gets the owner's words and goes on from the first change, or it would have nothing new to commit.
  const corrected = ["push", "open", "push", "update"];
  const approvalId = await request("the request for the corrected change", corrected, firstId);
  expect(new Set(reviews).size, "the corrected change is reviewed again").toBe(reviewed ? 2 : 0);
  const late = await factory(["approve", firstId], codeOf(secret));
  expect(late.text).toMatch(/This approval request is closed/);
  // The card shows what the push published, read from the real mirror. The ticket's title is another text.
  const shown = await factory(["approve", approvalId, "--full"]);
  expect(shown.text).toMatch(
    /Commits: 2, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world"\n\s+[0-9a-f]{12} "Say how big the world is"\n/,
  );
  expect(shown.text).toMatch(/ticket's code and address were searched for/);
  // Only the owner can say whether the corrected change does what they wrote.
  expect(shown.text, shown.text).toMatch(/MAKE A CRITICAL CHANGE.*You sent this ticket's change back/s);
  const unlessCritical = await factory(["approve", approvalId, "--unless-critical"], codeOf(secret));
  expect(unlessCritical.code, unlessCritical.text).not.toBe(0);
  const wrong = await factory(["approve", approvalId], codeOf(randomBytes(20)));
  expect(wrong.code, wrong.text).not.toBe(0);
  expect(kinds()).toStrictEqual(corrected);
  if (reviewed) writeFileSync(dying, moment);
  // Main moves while the owner decides, so their yes is for a commit that no longer fits. The worker dies in the join.
  const newMain = reviewed ? await moveBranch({ folder: outside, repo }, { "other.txt": "Other work\n" }) : null;
  const code = codeOf(secret);
  const approved = await factory(["approve", approvalId], code);
  expect(approved.code, approved.text).toBe(0);
  let card = shown.text;
  let read = "";
  if (newMain) {
    await died(now);
    now = await start();
    if ((await gate()).draining !== true) expect.unreachable();
    corrected.push("push", "update");
    await item("the joined change", 300_000, now.ended, () => kinds().length >= corrected.length);
    let nextId = "";
    await item("the second approval request", 300_000, now.ended, (text) => {
      nextId = /"waitingApprovals":\["([^"]+)"/.exec(text)?.[1] ?? "";
      return nextId !== "" && nextId !== approvalId;
    });
    expect(kinds(), "the approval of the earlier commit merged nothing").toStrictEqual(corrected);
    card = (await factory(["approve", nextId, "--full"])).text;
    expect(card).toMatch(/The target branch "main" has moved\./);
    expect(card).toMatch(/no second agent has read it/);
    expect(card, "the join hides what the reviewer said about the commit before it").toMatch(objection);
    // The join began no other review, and the owner must not take the one there was for one of this commit.
    const { text: joined } = await factory(["status", itemId]);
    const { review } = JSON.parse((await factory(["status", itemId, "--json"])).text);
    expect(review.runId).toBe(reviews.at(-1));
    if (!joined.includes(`commit ${review.headRevision}). It read this commit`)) expect.unreachable(joined);
    expect(joined).toMatch(/Later work, if any, was not reviewed\./);
    const asked = /^ {2}For commit: ([0-9a-f]{40})$/m.exec(joined)?.[1];
    if (!(asked !== undefined && asked !== review.headRevision)) expect.unreachable(joined);
    if (!card.includes(`now:    ${newMain}`)) expect.unreachable(card);
    // The join goes on top of the published commits, on the same pull request.
    expect(card).toMatch(
      /Commits: 3, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world"\n\s+[0-9a-f]{12} "Say how big the world is"\n\s+[0-9a-f]{12} "Join the updated target branch"\n/,
    );
    // Other people's work is not a part of what the owner approves.
    if (!(card.includes("greeting.txt") && !card.includes("other.txt"))) expect.unreachable(card);
    read = (await factory(["diff", nextId, "--json"])).text;
    // A code opens one approval only.
    const fresh = await until("the next code", 60_000, () => (codeOf(secret) === code ? undefined : codeOf(secret)));
    const again = await factory(["approve", nextId], fresh);
    expect(again.code, again.text).toBe(0);
  }
  await item("the merge", 900_000, now.ended, (text) => /"status":"closed"/.test(text));
  expect(kinds()).toStrictEqual([...corrected, "merge"]);
  // The runner's numbers came all the way to the owner's terminal.
  const used = (await factory(["status", itemId])).text;
  expect(used).toMatch(/^Agent time: /m);
  // The reviewer's turns cost the owner as much as the writer's.
  const counted = reviewed
    ? /^Tokens: 60 new input, 4,000 cached input, 80 output/m
    : /^Tokens: 30 new input, 2,000 cached input, 40 output/m;
  expect(used).toMatch(counted);
  // The words came from the commit, and are the ones that the card showed.
  const { pulls } = JSON.parse(readFileSync(join(outside, "remote.json"), "utf8"));
  const title = "Say hello to the world";
  const review = newMain ? "A second agent raised an objection." : "No second agent reviewed this change.";
  const words = `## Summary

> Say how big the world is

- \`greeting.txt\` +1 -1

## Evidence

The factory ran none of the ticket's commands on this commit.

- ${review}

## Merge Danger

No fixed file rule flagged this change.

This change was made by the factory.`;
  expect(pulls).toMatchObject([{ title, body: words }]);
  if (!card.includes(`Pull request title: ${JSON.stringify(title)}\n`)) expect.unreachable(card);
  if (!card.includes(`Pull request text: ${JSON.stringify(words)}\n`)) expect.unreachable(card);
  // The write that died with its worker. An absence that is taken for a proof too soon would send it twice on a real host.
  const lost = { "before the push": "push", "before the opening": "open" }[moment];
  if (lost) {
    const calls = readFileSync(join(outside, "calls"), "utf8").trim().split("\n");
    const times = (what: string) =>
      calls.filter((line) => line.replace(/^\d+ /, "") === what).map((line) => Number.parseInt(line, 10));
    const [died = 0, again = 0, ...more] = times(lost);
    // The correction is pushed, too. Its pull request is only updated.
    const later = lost === "push" ? 1 : 0;
    // The settle time counts from the record just before the call, so a little less than all of it lies between the calls.
    const unsettled = died + SETTLE_TIME_MS - 10_000;
    if (!(again > unsettled && more.length === later))
      expect.unreachable(`sent again too soon or too often:\n${calls.join("\n")}`);
    if (!times(`no ${lost}`).some((at) => at > died && at < unsettled))
      expect.unreachable(`nobody looked before the settle time was over:\n${calls.join("\n")}`);
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", join(outside, "repository.git"), ...args], { encoding: "utf8" });
  expect(git("show", "main:greeting.txt")).toBe("Hello, wide world\n");
  // The owner wrote it to the agent, and to nobody else.
  if (
    [git("log", "--all", "--format=%B%n%D"), readFileSync(join(outside, "remote.json"), "utf8")].some((text) =>
      text.includes(OWNERS_NOTE),
    )
  )
    expect.unreachable();
  if (newMain) {
    expect(git("show", "main:other.txt")).toBe("Other work\n");
    if (git("rev-list", "--first-parent", `${newMain}..main`).trim().split("\n").length !== 1) expect.unreachable();
    // What the owner approved is what was pushed: the join with the new main, with exactly the diff that they could read.
    const seen = JSON.parse(read);
    const pushed = git("rev-parse", "main^2").trim();
    if (seen.commit !== pushed) expect.unreachable();
    if (!card.includes(seen.scopeDigest)) expect.unreachable(card);
    const published = writes()[2]?.split(" ")[2];
    expect(git("show", "-s", "--format=%P", pushed).trim()).toBe(`${published} ${newMain}`);
    const same = ["--no-renames", "--no-ext-diff", "--no-textconv", "--binary", "--full-index"];
    const diff = git("diff", ...same, newMain, pushed);
    expect(Buffer.from(seen.bytes, "base64").toString()).toBe(diff);
    expect(seen.diffDigest).toBe(`sha256:${createHash("sha256").update(diff).digest("hex")}`);
  }
  await waitForUpdate(owner, projects, inspect, 60_000);
  expect(await now.stop()).toBe("stopped");

  // One run for the killed runner and one after it, or one that both attempts share with a token each.
  if (new Set(keys).size !== 4) expect.unreachable();
  assertNoSecrets({ tokens, secret, stack }, logins, keys, output);
}, 2_100_000);
