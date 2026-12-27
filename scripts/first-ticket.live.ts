// One ticket from its start to the merge, through all programs as `pnpm factory:up` plans them. PostgreSQL, Temporal,
// the containers and the approval code are real. The model, the code host and the tracker are stand-ins.
// Run with node --test scripts/first-ticket.live.ts after building sandbox-base:local. It needs Docker and python3.

import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { moveBranch, SETTLE_TIME_MS, seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import { type Machine, plan, prepare, readProject, readStack, startLogins } from "../deploy/local/factory.ts";
import { type Program, supervise } from "../deploy/local/supervisor.ts";
import { blockers, waitForUpdate } from "../deploy/local/update.ts";
import {
  ACCOUNT,
  codeOf,
  emptyHome,
  inRepository,
  installClaude,
  OWNERS_NOTE,
  ownerSteps,
  ownersTerminal,
  repository,
  until,
} from "./first-ticket-machine.ts";

const run = promisify(execFile);
const repo = { owner: "octo", name: "widget", defaultBranch: "main" };

/** When the worker is killed. After the push is the hardest moment: it went out, and nothing here knows. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof runs directly.
const moment = process.env.FIRST_TICKET_WORKER_DIES ?? "after the push";
/**
 * With one of the moments a second agent reads the change before the owner is asked. It is the one with a join, because
 * only there does the owner approve another commit than the one that was read. The rest stays the same.
 */
const reviewed = moment === "during the join";

/** A machine with the owner's three steps done, and the outside world in a folder. */
async function machine(workType: string) {
  const { user, env, outside, at } = await emptyHome();
  const node = async (...args: string[]) =>
    (await run(process.execPath, args, { cwd: repository, env: { ...env, FACTORY_LOGIN_ROOT: at.logins } })).stdout;
  await node("deploy/local/factory.ts", "secrets");
  const { secret, account, approvalCode, project: writeProject } = ownerSteps(at);
  account();
  approvalCode();
  writeProject(true, workType);

  await seedRepository({ folder: outside, repo }, { "greeting.txt": "Hello\n" }, "sha1");
  const ticket = { identifier: "EX-1", teamId: "team-1", title: "Greet the world", description: "Say hello to all." };
  writeFileSync(join(outside, "tickets.json"), JSON.stringify([ticket]));

  const { claude, turns, tokens, faults } = installClaude(user);
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { cwd: inRepository("deploy/local"), env, encoding: "utf8" });
  const image = docker("image", "inspect", "sandbox-base:local", "--format", "{{index .RepoDigests 0}}").trim();
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof uses the Docker endpoint of its caller.
  const dockerSocket = /^unix:\/\/(.*)$/.exec(process.env.DOCKER_HOST ?? "")?.[1] ?? "/var/run/docker.sock";
  const scanner = (await node("packages/platform/scan/scripts/fetch-gitleaks.ts")).trim();
  const project = readProject(at);
  assert.ok(!Array.isArray(project), String(project));
  const facts: Machine = {
    project,
    build: "build-1",
    linearPlugin: "/none",
    dockerSocket,
    image,
    scanner,
    claudeProgram: claude,
  };
  const stack = readStack(docker("compose", "config", "--format", "json"));
  const token = (await node("apps/api/src/main.ts", "login", "create", "desk")).trim();
  return { user, at, env, outside, turns, tokens, faults, secret, facts, stack, project, token };
}

// Why: every part is tested alone. Only this shows that what one program writes is what the next one reads, that the
// owner's three steps are enough for a merge, and that a killed program costs neither the work nor a second push.
test("a ticket is worked on, sent back, corrected, approved and merged once, though the runner and the worker are killed", {
  timeout: 2_100_000,
}, async (t) => {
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
  assert.ok(local);
  const shell = async (program: Program, command: readonly string[]) => {
    const [file = "", ...args] = command;
    const { stdout, stderr } = await run(file, args, { cwd: program.cwd, env: program.env, maxBuffer: 1e8 });
    output.push(stdout, stderr);
  };
  t.after(() => shell(local, [local.command[0], "reset"]));
  // With their times these two lines divide what comes before the first program.
  report("The home is ready");
  await shell(local, local.command);
  report("The stack runs");

  const entry = inRepository("scripts/first-ticket-program.ts");
  const standIns: Record<string, readonly [string, ...string[]]> = {
    "project setup": [process.execPath, entry, "setup", project.file],
    API: [process.execPath, entry, "api"],
    worker: [process.execPath, entry, "worker"],
  };
  assert.deepEqual(
    rest.map(({ name }) => name),
    ["database migration", "project setup", "API", "board", "proxy", "worker", "runner"],
  );
  /** What `pnpm factory:up` does with the plan. Gives the process IDs once everything is ready. */
  async function start(update?: "partial" | "full", served = update !== "partial") {
    prepare(at, stack);
    keys.push(readFileSync(join(at.runner, "key"), "utf8"));
    const issued = await startLogins(at, env, report);
    logins.push(issued.token, issued.boardToken);
    const programs = plan(at, stack, facts, env, { stackRuns: true, afterUpdate: !!update, ...issued }).map(
      (program) => ({
        ...program,
        command:
          !served && program.name === "runner"
            ? ([process.execPath, "-e", "process.exit(75)"] as const)
            : (standIns[program.name] ?? program.command),
        env: {
          ...program.env,
          ...(program.name in standIns && { FIRST_TICKET_OUTSIDE: outside }),
          ...(program.name === "runner" && {
            FACTORY_TEST_STAND_INS: "allowed",
            FACTORY_CLAUDE_PROGRAM: facts.claudeProgram,
          }),
        },
      }),
    );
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
    t.after(async () => {
      stop.abort();
      await ended;
    });
    const early = await Promise.race([ready.promise, ended]);
    assert.equal(early, undefined, output.slice(-40).join("\n"));
    return {
      ended,
      runner: programs.find(({ name }) => name === "runner") ?? assert.fail("runner"),
      kill: (name: string) => process.kill(pids.get(name) ?? assert.fail(name), "SIGKILL"),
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

  // An upgrade from a version without a gate starts with an empty policy table.
  const gate = async () => {
    const { code, text } = await factory(["admission", "status", "--json"]);
    assert.equal(code, 0, text);
    return JSON.parse(text);
  };
  const projects = [project.projectId];
  const inspect = () => blockers(at, stack, projects);
  const partial = await start("partial");
  assert.equal((await gate()).draining, true);
  assert.equal(await partial.stop(), "stopped");
  await waitForUpdate(undefined, projects, inspect, 0);
  const first = await start("full");
  assert.equal((await gate()).draining, false);
  const intake = await factory(["start", "EX-1", "--json"]);
  const itemId = /item-[0-9a-f]{64}/.exec(intake.text)?.[0];
  assert.ok(itemId, intake.text);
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
  const host = join(at.data, project.projectId, "host");
  const cleanUp = async ({ runner }: { runner: Program }) => {
    // It starts no agent, so it needs none of the runner's other settings.
    const names = ["PATH", "HOME", "FACTORY_DATA_ROOT", "FACTORY_DOCKER_SOCKET", "FACTORY_HOST_ID"];
    names.push("FACTORY_SANDBOX_IMAGE", "FACTORY_PROXY_ID_FILE", "FACTORY_PROXY_SETTINGS");
    const { stderr } = await run(process.execPath, ["apps/runner/src/main.ts", "clean-up"], {
      cwd: runner.cwd,
      env: Object.fromEntries(names.map((name) => [name, runner.env[name]])),
    });
    report(`clean-up: ${stderr}`);
    return stderr;
  };
  assert.match(await cleanUp(first), /is used by a runner \(process \d+\), so nothing of it was removed/);
  first.kill("runner");
  assert.match(await first.ended, /^runner was stopped by SIGKILL/);
  // The factory runs again, but nobody serves the project, for example because the owner stopped it.
  assert.ok(existsSync(join(host, "active.json")));
  const unserved = await start(undefined, false);
  assert.match(await cleanUp(unserved), /What its last run left was removed/);
  assert.ok(!existsSync(join(host, "active.json")));
  assert.equal(await unserved.stop(), "stopped");
  // From here on the ticket goes on without the folders of that run.

  const second = await start();
  const approvalIn = (text: string) => /"waitingApprovals":\["([^"]+)"/.exec(text)?.[1];
  /** The run of the review that each request came with. */
  const reviews: string[] = [];
  const request = async (what: string, other?: string) => {
    const waiting = await item(what, 300_000, second.ended, (text) => ![undefined, other].includes(approvalIn(text)));
    assert.deepEqual(writes(), [], "something left before the approval");
    const { text: told } = await factory(["status", itemId]);
    if (reviewed) {
      // What the reviewer answered is there in time, and its objection doesn't keep the request from the owner.
      const review = { variant: "answered", answer: "ask_owner", summary: "It changes the greeting." };
      assert.partialDeepStrictEqual(waiting.review, review);
      assert.match(told, /unsure: "Is this the wanted greeting\?" in "greeting\.txt"/);
      assert.ok(told.includes(`\n  For commit: ${waiting.review.headRevision}\n`), told);
      reviews.push(waiting.review.runId);
    } else assert.doesNotMatch(told, /Review/);
    return approvalIn(JSON.stringify(waiting)) ?? "";
  };
  const firstId = await request("the first approval request");
  // The update must leave this build running. The owner can still send back and approve while drained.
  const owner = { baseUrl: `http://127.0.0.1:${env.FACTORY_PORT}`, token };
  await assert.rejects(waitForUpdate(undefined, projects, inspect, 0), /approvals/);
  await assert.rejects(waitForUpdate(owner, projects, inspect, 0), new RegExp(itemId));
  assert.equal((await gate()).draining, true);
  // Were every real change critical, nobody could ever approve for the owner. A reviewer's objection is for them alone.
  const firstCard = await factory(["approve", firstId, "--full"]);
  const objection = /MAKE A CRITICAL CHANGE.*review_objection: The reviewer asks you to look at this change\./s;
  assert.match(firstCard.text, reviewed ? objection : /No fixed rule calls this change critical/, firstCard.text);
  const back = await factory(["send-back", firstId, OWNERS_NOTE]);
  assert.equal(back.code, 0, back.text);
  // The next run gets the owner's words and goes on from the first change, or it would have nothing new to commit.
  const approvalId = await request("the request for the corrected change", firstId);
  assert.equal(new Set(reviews).size, reviewed ? 2 : 0, "the corrected change is reviewed again");
  const late = await factory(["approve", firstId], codeOf(secret));
  assert.match(late.text, /This approval request is closed/);
  // The card shows what the push publishes, read from the real mirror. The ticket's title is another text.
  const shown = await factory(["approve", approvalId, "--full"]);
  assert.match(
    shown.text,
    /Commits: 2, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world"\n\s+[0-9a-f]{12} "Say how big the world is"\n/,
  );
  assert.match(shown.text, /ticket's code and address were searched for/);
  // Only the owner can say whether the corrected change does what they wrote.
  assert.match(shown.text, /MAKE A CRITICAL CHANGE.*You sent this ticket's change back/s, shown.text);
  const unlessCritical = await factory(["approve", approvalId, "--unless-critical"], codeOf(secret));
  assert.notEqual(unlessCritical.code, 0, unlessCritical.text);
  const wrong = await factory(["approve", approvalId], codeOf(randomBytes(20)));
  assert.notEqual(wrong.code, 0, wrong.text);
  assert.deepEqual(writes(), []);
  const dying = join(outside, "worker-dies");
  writeFileSync(dying, moment);
  // Main moves while the owner decides, so their yes is for a commit that no longer fits. The worker dies in the join.
  const newMain =
    moment === "during the join" ? await moveBranch({ folder: outside, repo }, { "other.txt": "Other work\n" }) : null;
  const code = codeOf(secret);
  const approved = await factory(["approve", approvalId], code);
  assert.equal(approved.code, 0, approved.text);
  assert.match(await second.ended, /^worker was stopped by SIGKILL/);
  assert.equal(existsSync(dying), false, "the worker did not die where it should");

  const third = await start();
  assert.equal((await gate()).draining, true);
  let card = shown.text;
  let read = "";
  if (newMain) {
    let nextId = "";
    await item("the second approval request", 300_000, third.ended, (text) => {
      nextId = /"waitingApprovals":\["([^"]+)"/.exec(text)?.[1] ?? "";
      return nextId !== "" && nextId !== approvalId;
    });
    assert.deepEqual(writes(), [], "something left with the approval of the earlier commit");
    card = (await factory(["approve", nextId, "--full"])).text;
    assert.match(card, /The target branch "main" has moved\./);
    assert.match(card, /no second agent has read it/);
    assert.match(card, objection, "the join hides what the reviewer said about the commit before it");
    // The join began no other review, and the owner must not take the one there was for one of this commit.
    const { text: joined } = await factory(["status", itemId]);
    const { review } = JSON.parse((await factory(["status", itemId, "--json"])).text);
    assert.equal(review.runId, reviews.at(-1));
    assert.ok(joined.includes(`commit ${review.headRevision}). It read this commit`), joined);
    assert.match(joined, /Later work, if any, was not reviewed\./);
    const asked = /^ {2}For commit: ([0-9a-f]{40})$/m.exec(joined)?.[1];
    assert.ok(asked !== undefined && asked !== review.headRevision, joined);
    assert.ok(card.includes(`now:    ${newMain}`), card);
    // The agent's own commits aren't published: one commit with their messages is. The correction is in it, too.
    assert.match(
      card,
      /Commits: 1, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world\\n\\nSay how big the world is"\n/,
    );
    // Other people's work is not a part of what the owner approves.
    assert.ok(card.includes("greeting.txt") && !card.includes("other.txt"), card);
    read = (await factory(["diff", nextId, "--json"])).text;
    // A code opens one approval only.
    const fresh = await until("the next code", 60_000, () => (codeOf(secret) === code ? undefined : codeOf(secret)));
    const again = await factory(["approve", nextId], fresh);
    assert.equal(again.code, 0, again.text);
  }
  // A write that never left is sent again only when it can't land any more: once the code host's settle time is over.
  await item("the merge", 900_000, third.ended, (text) => /"status":"closed"/.test(text));
  assert.deepEqual(
    writes().map((line) => line.split(" ")[0]),
    ["push", "open", "merge"],
  );
  // The runner's numbers came all the way to the owner's terminal.
  const used = (await factory(["status", itemId])).text;
  assert.match(used, /^Agent time: /m);
  // The reviewer's turns cost the owner as much as the writer's.
  const counted = reviewed
    ? /^Tokens: 60 new input, 4,000 cached input, 80 output/m
    : /^Tokens: 30 new input, 2,000 cached input, 40 output/m;
  assert.match(used, counted);
  // The words came from the commit, and are the ones that the card showed.
  const { pulls } = JSON.parse(readFileSync(join(outside, "remote.json"), "utf8"));
  const title = "Say hello to the world";
  const words = `\`\`\`\nSay hello to the world\n\n${newMain ? "" : "---\n\n"}Say how big the world is\n\`\`\`\n\nThis change was made by the factory and approved there. Its records name who approved it.`;
  assert.partialDeepStrictEqual(pulls, [{ title, body: words }]);
  assert.ok(card.includes(`Pull request title: ${JSON.stringify(title)}\n`), card);
  assert.ok(card.includes(`Pull request text: ${JSON.stringify(words)}\n`), card);
  // The write that died with its worker. An absence that is taken for a proof too soon would send it twice on a real host.
  const lost = { "before the push": "push", "before the opening": "open" }[moment];
  if (lost) {
    const calls = readFileSync(join(outside, "calls"), "utf8").trim().split("\n");
    const times = (what: string) =>
      calls.filter((line) => line.replace(/^\d+ /, "") === what).map((line) => Number.parseInt(line, 10));
    const [died = 0, again = 0, ...more] = times(lost);
    // The settle time counts from the record just before the call, so a little less than all of it lies between the calls.
    const unsettled = died + SETTLE_TIME_MS - 10_000;
    assert.ok(again > unsettled && more.length === 0, `sent again too soon or too often:\n${calls.join("\n")}`);
    assert.ok(
      times(`no ${lost}`).some((at) => at > died && at < unsettled),
      `nobody looked before the settle time was over:\n${calls.join("\n")}`,
    );
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", join(outside, "repository.git"), ...args], { encoding: "utf8" });
  assert.equal(git("show", "main:greeting.txt"), "Hello, wide world\n");
  // The owner wrote it to the agent, and to nobody else.
  assert.ok(
    ![git("log", "--all", "--format=%B%n%D"), readFileSync(join(outside, "remote.json"), "utf8")].some((text) =>
      text.includes(OWNERS_NOTE),
    ),
  );
  if (newMain) {
    assert.equal(git("show", "main:other.txt"), "Other work\n");
    assert.equal(git("rev-list", "--first-parent", `${newMain}..main`).trim().split("\n").length, 1);
    // What the owner approved is what was pushed: one commit on the new main, with exactly the diff that they could read.
    const seen = JSON.parse(read);
    const pushed = git("rev-parse", "main^2").trim();
    assert.equal(seen.commit, pushed);
    assert.ok(card.includes(seen.scopeDigest), card);
    assert.equal(git("show", "-s", "--format=%P", pushed).trim(), newMain);
    const same = ["--no-renames", "--no-ext-diff", "--no-textconv", "--binary", "--full-index"];
    const diff = git("diff", ...same, newMain, pushed);
    assert.equal(Buffer.from(seen.bytes, "base64").toString(), diff);
    assert.equal(seen.diffDigest, `sha256:${createHash("sha256").update(diff).digest("hex")}`);
  }
  await waitForUpdate(owner, projects, inspect, 60_000);
  assert.equal(await third.stop(), "stopped");

  const said = output.join("\n");
  const runTokens = [...new Set(readFileSync(tokens, "utf8").trim().split("\n"))];
  // One run for the killed runner and one after it, or one that both attempts share with a token each.
  assert.ok(runTokens.length >= 2 && runTokens.every((each) => each.length >= 43), "the run tokens were not collected");
  assert.equal(new Set(keys).size, 4);
  // Storage knows a login and a token by its digest, so a printed digest is a leak, too.
  const digests = [...logins, ...runTokens].flatMap((each) => {
    const digest = createHash("sha256").update(each).digest();
    return [digest.toString("hex"), digest.toString("base64url")];
  });
  const hidden = [ACCOUNT, secret.toString("hex"), ...logins, ...Object.values(stack.passwords), ...keys];
  hidden.push(...runTokens, ...digests);
  for (const value of hidden) assert.ok(!said.includes(value), "a program printed a secret");
});
