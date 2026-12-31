// `pnpm factory:update` takes the newest version and starts the factory with it. Open tickets stay open.
// The running factory loads files of the checkout at any time, so they change only while it is stopped.
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { readVersion, replaceVersion, transition } from "../../apps/api/src/bindings/new-version.ts";
import { isGitObjectId } from "../../packages/connectors/github/src/index.ts";
import type { WorkList } from "../../packages/contracts/src/index.ts";
import { createClient } from "../../packages/contracts/src/sdk.ts";
import { readRoundRetry, statusSentence } from "../../packages/contracts/src/words/index.ts";
import { readBuild } from "./build.ts";
import {
  databaseEnv,
  onlyStart,
  type Places,
  places,
  Refused,
  readStack,
  restartEnvironment,
  type StartStep,
} from "./factory.ts";
import {
  checkLauncher,
  type MaintenanceSystem,
  onlyMaintenance,
  read,
  recordedLauncher,
  requireClear,
  selected,
  waitForAdditions,
} from "./maintenance.ts";
import { additionProblem } from "./recovery.ts";

const ROOT = join(import.meta.dirname, "../..");
const call = { timeoutMs: 15_000 };
/** The launcher gives each of its programs its own time to stop, and the API the most. */
const STOP_WITHIN_MS = 360_000;
/** For a program that hangs. */
const PROGRAM_WITHIN_MS = 1_800_000;
/** The worker looks for lost workflows once a minute, and a step that finds no runner fails after one. */
const LOOK_AFTER_MS = 75_000;
const CHECKS = `query($owner:String!,$name:String!,$sha:GitObjectID!){repository(owner:$owner,name:$name){object(oid:$sha){
  ...on Commit{statusCheckRollup{state} checkSuites(first:100){nodes{status conclusion branch{name} workflowRun{event workflow{resourcePath}}}}}
}}}`;
interface Checks {
  statusCheckRollup: { state: string } | null;
  checkSuites: {
    nodes: {
      status: string;
      conclusion: string | null;
      branch: { name: string } | null;
      workflowRun: { event: string; workflow: { resourcePath: string } } | null;
    }[];
  } | null;
}
const ENDED = ["delivered", "closed", "failed", "cancelled", "taken_over"];

type Ticket = WorkList["items"][number];
export interface Ended {
  code: number;
  said: string;
}
interface Started {
  /** Settles once it runs. */
  readonly running: Promise<void>;
  readonly ended: Promise<Ended>;
  /** Whether it has begun to bring the database to its version. */
  migrating(): boolean;
  /** The projects that take no new ticket, as it said last. */
  closed(): readonly string[];
  kill(signal: NodeJS.Signals): void;
}
export interface UpdateSystem
  extends Pick<MaintenanceSystem, "docker" | "checkLauncher" | "openLock" | "build" | "now" | "sleep" | "output"> {
  root?: string;
  run?: typeof runProgram;
  start?: typeof startFactory;
  stop?: (pid: number) => void;
  tickets?: typeof readTickets;
}

/** In a group of its own: Ctrl-C must not cut the change of the version in two. At the limit the whole group ends. */
function runProgram(file: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let said = "";
    const limit = setTimeout(() => {
      said += `\nIt was ended after ${PROGRAM_WITHIN_MS / 60_000} minutes.`;
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        // It ended in the meantime.
      }
    }, PROGRAM_WITHIN_MS);
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      stdout += text;
      said = (said + text).slice(-2000);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      said = (said + text).slice(-2000);
    });
    const failed = (why: string) => reject(new Refused(`${basename(file)} ${args[0]} failed. ${why.trim()}`));
    child.once("error", (error) => {
      clearTimeout(limit);
      failed(error.message);
    });
    child.once("close", (code) => {
      clearTimeout(limit);
      if (code === 0) resolve(stdout.trim());
      else failed(said);
    });
  });
}

function follow(child: ChildProcess): Pick<Started, "ended" | "kill"> {
  let said = "";
  child.stderr?.setEncoding("utf8").on("data", (text: string) => {
    process.stderr.write(text);
    said = (said + text).slice(-2000);
  });
  const ended = once(child, "close").then(
    ([code]) => ({ code: typeof code === "number" ? code : 1, said: said.trim() }),
    (error: Error) => ({ code: 1, said: error.message }),
  );
  return { ended, kill: (signal: NodeJS.Signals) => void child.kill(signal) };
}

// Keep the request to stop distinct from an owner's SIGTERM. Only the launcher forwards terminal signals.
export function startUpdate(args: string[], cwd: string, env: NodeJS.ProcessEnv, stop: () => void) {
  const child = spawn(process.execPath, args, {
    cwd,
    env,
    detached: true,
    stdio: ["inherit", "inherit", "pipe", "ipc"],
  });
  child.once("message", (message) => {
    if (message === "stop") stop();
  });
  return follow(child);
}

function startFactory(root: string, env: NodeJS.ProcessEnv): Started {
  const child = spawn(process.execPath, ["deploy/local/factory.ts", "up"], {
    cwd: root,
    env,
    stdio: ["inherit", "inherit", "pipe", "ipc"],
  });
  const command = follow(child);
  let migrating = false;
  let closed: readonly string[] = [];
  // The previous version is the one that this command belongs to, so it speaks the same way.
  const running = new Promise<void>((resolve) =>
    child.on("message", (step: StartStep) => {
      if (step === "migrating") migrating = true;
      else if (Array.isArray(step?.closed)) {
        closed = step.closed;
        resolve();
      }
    }),
  );
  return { running, ...command, migrating: () => migrating, closed: () => closed };
}

/** Every ticket of every project, read with the login that each start makes for the owner's terminal. */
async function readTickets({ home }: Places): Promise<Ticket[]> {
  const { url, token } = read<{ url: string; token: string }>(join(home, "client.json"));
  const owner = { baseUrl: url, token };
  const { authorizedChoices } = await createClient(owner).getCapabilities(call);
  const found: Ticket[] = [];
  for (const projectId of authorizedChoices) {
    const client = createClient({ ...owner, projectId });
    let cursor: string | undefined;
    do {
      const page = await client.listWork(cursor === undefined ? {} : { cursor }, call);
      found.push(...page.items);
      cursor = page.next;
    } while (cursor !== undefined);
  }
  return found;
}

const sentence = ({ status: work, reason, progress }: Ticket, at: number) =>
  statusSentence({ work, reason, progress, openApprovals: null }, at);

const notRunning = (projectId: string) => `Its project ${projectId} doesn't run. The lines above say why.`;

/** Why a ticket that was open doesn't go on by itself. */
function heldBack(before: Ticket, after: Ticket | undefined, ready: readonly string[], at: number) {
  const { status, projectId } = (after ?? before).status;
  if (after && (status === "delivered" || status === "closed")) return undefined;
  if (after && ENDED.includes(status)) return sentence(after, at).now;
  if (!ready.includes(projectId)) return notRunning(projectId);
  if (!after) return "It is not in the list of tickets any more.";
  const { now, next, action } = sentence(after, at);
  if (action === "workflow_missing") return now;
  if (action === "plan_publication") return `${now} ${next}`;
  const needsOwner =
    status.startsWith("parked_") || ((action === "resume" || action === "end") && !readRoundRetry(after.reason));
  if (!needsOwner) return undefined;
  return after !== before && now === sentence(before, at).now ? `${now} That was so before the update.` : now;
}

/**
 * A ticket can start an agent just before the update begins. So the choice becomes due again, and the API puts it back
 * to waiting if there is work now. In both states no agent's turn and no merge begins, so what it finds stays true
 * until the stop. Tells whether the factory may be stopped.
 */
async function stillIdle({ home }: Places, version: string, to: string) {
  const updating = readVersion(version);
  if (updating?.state !== "updating" || updating.choice === "now") return true;
  if (!replaceVersion(version, updating, transition(updating, { type: "prepared" }))) return false;
  let problem = "";
  try {
    const { url, token } = read<{ url: string; token: string }>(join(home, "client.json"));
    const { waitingFor } = await createClient({ baseUrl: url, token }).getNewVersion(call);
    if (waitingFor.length) problem = "The API could not save that the update waits again.";
  } catch (error) {
    problem = why(error);
  }
  const due = readVersion(version);
  // The API or the owner withdrew it, or a newer version was found, which needs its own preparation.
  if (due?.state !== "due" || due.available !== to) return false;
  if (!replaceVersion(version, due, transition(due, { type: "began" }))) return false;
  if (problem && due.choice !== "now")
    throw new Refused(`Could not check for running work before the stop. Choose again. ${problem}`);
  return true;
}

/** The commit to take. Undefined if it runs already. */
async function newest(root: string, env: NodeJS.ProcessEnv, from: string, run: typeof runProgram, chosen?: string) {
  const git = (...args: string[]) => run("git", args, root, env);
  await git("fetch", "--quiet", "origin", "main");
  const head = await git("rev-parse", "FETCH_HEAD");
  const to = chosen ?? head;
  if (to === from) return undefined;
  const base = await git("merge-base", from, to);
  if (chosen && base === chosen) return undefined;
  if (chosen && chosen !== head && (await git("merge-base", chosen, head)) !== chosen)
    throw new Refused("The chosen commit is not on main.");
  if (base !== from)
    throw new Refused("This checkout has commits that main doesn't have. Go back to a commit of main first.");
  const url = await git("remote", "get-url", "origin");
  const [, owner, name] = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url) ?? [];
  if (!owner || !name) throw new Refused("The remote origin is not on GitHub, so the checks can't be read.");
  const values = [`query=${CHECKS}`, `owner=${owner}`, `name=${name}`, `sha=${to}`].flatMap((value) => ["-f", value]);
  const answer = await run("gh", ["api", "graphql", ...values, "--jq", ".data.repository.object"], root, env);
  const checks: Checks | null = JSON.parse(answer || "null");
  // The same commit can have green checks from a pull request, a merge queue or another workflow before main's own have
  // begun. Those are the run of ci.yml for the push. Another workflow can have the same name, but not the same file.
  const own = (checks?.checkSuites?.nodes ?? []).filter(
    ({ branch, workflowRun: run }) =>
      branch?.name === "main" && run?.event === "push" && run.workflow.resourcePath.endsWith("/ci.yml"),
  );
  const failed = own.find(({ conclusion }) => conclusion !== "SUCCESS");
  const state = !own.length
    ? "main's ci has no result for it yet"
    : own.some(({ status }) => status !== "COMPLETED")
      ? "they still run"
      : failed
        ? failed.conclusion
        : checks?.statusCheckRollup?.state;
  if (state !== "SUCCESS")
    throw new Refused(
      `The checks of ${to.slice(0, 12)} are not green: ${state?.toLowerCase() ?? "a result is missing"}.`,
    );
  return to;
}

/** Fetches what the new version needs and lets it check this machine. Tells whether it would change the database. */
async function prepare(root: string, env: NodeJS.ProcessEnv, to: string, run: typeof runProgram) {
  const folder = mkdtempSync(join(tmpdir(), "factory-update-"));
  const next = join(folder, "next");
  try {
    await run("git", ["worktree", "add", "--quiet", "--detach", next, to], root, env);
    for (const name of [".env", "overlay.yaml"]) {
      const own = join(root, "deploy/local", name);
      if (existsSync(own)) copyFileSync(own, join(next, "deploy/local", name));
    }
    await run("pnpm", ["install", "--frozen-lockfile"], next, env);
    const said = await run(process.execPath, ["deploy/local/check.ts"], next, env);
    return said.split("\n").at(-1) !== "ready";
  } finally {
    await run("git", ["worktree", "remove", "--force", next], root, env).catch(() => {});
    rmSync(folder, { recursive: true, force: true });
  }
}

const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function localStack(
  home: Places,
  root: string,
  env: NodeJS.ProcessEnv,
  run: typeof runProgram,
  system: UpdateSystem,
) {
  const folder = join(root, "deploy/local");
  const { at, env: chosen, config, pair } = selected(home, env, folder, system.docker);
  const docker = (...args: string[]) => run("docker", args, folder, chosen);
  return { at, docker, managed: !!pair, config: config ?? (await docker("compose", "config", "--format", "json")) };
}

/** The open tickets of every project in the database. The API lists only those of the projects that it serves. */
async function storedTickets(...stack: Parameters<typeof localStack>) {
  const [, root, , run] = stack;
  const { at, config } = await localStack(...stack);
  const settings = databaseEnv(at, readStack(config));
  const said = await run(process.execPath, ["apps/migrate/src/main.ts", "inventory"], root, settings);
  type Row = { itemId: string };
  const { projects }: { projects: { projectId: string; intakes: Row[]; items: Row[] }[] } = JSON.parse(said);
  return projects.flatMap(({ projectId, intakes, items }) =>
    [...intakes, ...items].map(({ itemId }) => ({ projectId, itemId })),
  );
}

/**
 * Gives the step that copies the stopped database, with Temporal's state in the same volume, into a new volume. It stops
 * the local stack, also one that ran before the factory, so it refuses one that isn't verified as this installation's.
 * The next start starts it again. A container outside that stack could write on during the copy, so it also refuses a
 * volume that one uses.
 */
async function backUp(...stack: Parameters<typeof localStack>) {
  const { docker, config, managed } = await localStack(...stack);
  if (!managed)
    throw new Refused(
      "This command doesn't manage this installation, so it can't stop its stack to copy the database for the new " +
        "version.",
    );
  const { services, volumes } = JSON.parse(config);
  const volume: string = volumes["postgres-data"].name;
  const saved = `${volume}-before-update-${randomUUID()}`;
  const usedOnlyBy = async (own: string) => {
    if ((await docker("ps", "-q", "--no-trunc", "--filter", `volume=${volume}`)) !== own)
      throw new Refused(
        `Another container uses the database volume ${volume}, so it can't be copied: stop that container and update again.`,
      );
  };
  await usedOnlyBy(await docker("compose", "ps", "-q", "postgres"));
  return async () => {
    await docker("compose", "--project-name", JSON.parse(config).name, "down");
    // The stack can have been started again meanwhile, so its own container is refused too.
    await usedOnlyBy("");
    const mounts = ["-v", `${volume}:/from:ro`, "-v", `${saved}:/to`];
    const copy = ["--user", "0", "--entrypoint", "/bin/cp", services.postgres.image, "-a", "/from/.", "/to/"];
    await docker("run", "--rm", "--pull=never", "--network", "none", ...mounts, ...copy).catch((error: unknown) => {
      throw new Refused(`The database could not be copied, so the Docker volume ${saved} is no copy. ${why(error)}`);
    });
    return saved;
  };
}

/** A manual update stays with the factory. An automatic one hands it back to the stopped launcher. */
export async function updateCommand(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  system: UpdateSystem = {},
): Promise<number> {
  const handBack = args.length === 2 && args[1] === "--hand-back";
  if ((!handBack && args.length > 1) || (args.length && !isGitObjectId(args[0])))
    throw new Refused("Usage: pnpm factory:update [full commit ID]");
  const { root = realpathSync(ROOT), run = runProgram, start = startFactory, tickets = readTickets } = system;
  const { now = Date.now, sleep = pause, output = console } = system;
  // A limit that isn't reached must not keep this command alive.
  const limit = system.sleep ?? ((ms: number) => pause(ms, undefined, { ref: false }));
  const stop =
    system.stop ??
    ((pid: number) => {
      if (!handBack) return process.kill(pid, "SIGTERM");
      if (pid !== process.ppid || !process.send) throw new Refused("Only the running launcher can request hand-back.");
      process.send("stop");
    });
  const say = (line: string) => output.log(line);
  // Without a .git of its own, Git would change the checkout above this folder.
  if (!existsSync(join(root, ".git")))
    throw new Refused("This factory is not a Git checkout. For an installed release, install the newer one instead.");
  const home = places(undefined, env);
  using command = onlyMaintenance(home, system.openLock);
  requireClear(home);
  const launcher = recordedLauncher(home);
  if (!launcher) throw new Refused("The factory doesn't run. Start it first: pnpm factory:up");
  const stillRuns = () => (system.checkLauncher ?? checkLauncher)(home, launcher);
  await stillRuns();
  const build = await (system.build ?? readBuild)(env, root);
  if (!build || build.build !== build.commit.slice(0, 12))
    throw new Refused("This checkout has changes of its own. Commit them elsewhere or take them back first.");
  if (launcher.root !== root || launcher.build !== build.build)
    throw new Refused(
      "The running factory was not started from this checkout as it is now, so there would be no sure way back. " +
        `It runs from ${launcher.root ?? "an unknown folder"}. Update it there, or stop it and start it from here first.`,
    );
  const noAddition = () => {
    const problem = additionProblem(home.home);
    if (problem) throw new Refused(`A project is being added or changed. ${problem}`);
  };
  noAddition();
  const from = build.commit;
  const to = await newest(root, env, from, run, args[0]);
  if (!to) {
    say(
      args[0]
        ? `The factory already includes ${args[0].slice(0, 12)}.`
        : `The factory already has the newest version, ${from.slice(0, 12)}.`,
    );
    return 0;
  }
  say(`Preparing ${to.slice(0, 12)}. The factory still runs.`);
  const changesDatabase = await prepare(root, env, to, run);
  const backup = changesDatabase ? await backUp(home, root, env, run, system) : undefined;
  // The factory outlives this update, so it gets only the variables that a start keeps.
  const ask = (file: string, args: readonly string[], given: NodeJS.ProcessEnv) =>
    run(file, args, join(root, "deploy/local"), given);
  const startEnv = (await restartEnvironment("up", env, ask)) ?? { ...env };
  delete startEnv.FACTORY_HAND_BACK_TRIAL;
  const version = handBack
    ? join(selected(home, env, join(root, "deploy/local"), system.docker).at.data, "new-version.json")
    : undefined;
  const recordFailure = (reason: string) => {
    if (!version) return;
    try {
      const state = readVersion(version);
      if (state && state.state !== "current" && state.state !== "waiting" && state.state !== "due")
        replaceVersion(version, state, transition(state, { type: "rolled_back", reason }));
    } catch (error) {
      say(`Could not record the update failure. ${why(error)}`);
    }
  };
  // No project is added from here on.
  await waitForAdditions(home, now() + 5_000, system);
  noAddition();
  const readiness = () => read<{ ready: string[]; served: string[] }>(join(home.home, "readiness.json"));
  const { ready: ranBefore } = readiness();
  const listed = await tickets(home);
  const open = listed.filter(({ status }) => !ENDED.includes(status.status));
  // The list can take a while, so these are the last checks before the stop.
  await stillRuns();
  requireClear(home);
  if (version && !(await stillIdle(home, version, to))) {
    say("The factory still runs. The update waits again or was withdrawn.");
    return 0;
  }

  const change = async (commit: string) => {
    await run("git", ["reset", "--quiet", "--keep", commit], root, env);
    const install = ["install", "--frozen-lockfile", "--prefer-offline", "--config.confirmModulesPurge=false"];
    await run("pnpm", install, root, env);
  };
  const untilStopped = async () => {
    for (const until = now() + STOP_WITHIN_MS; ; await sleep(250)) {
      try {
        return onlyStart(home);
      } catch (error) {
        if (!(error instanceof Refused) || now() >= until) throw error;
      }
    }
  };
  const again = "Start it with: pnpm factory:up";
  let factory: Started | undefined;
  let interrupted = false;
  const bring = async (trial: "1" | "rollback") => {
    if (interrupted) throw new Refused("The update was interrupted.");
    const started = start(root, handBack ? { ...startEnv, FACTORY_HAND_BACK_TRIAL: trial } : startEnv);
    factory = started;
    const end = await Promise.race([started.ended, started.running]);
    if (end) throw new Refused(end.said || `It ended with exit code ${end.code} before everything ran.`);
    return started;
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  const pass = (signal: NodeJS.Signals) => {
    interrupted = true;
    factory?.kill(signal);
  };
  for (const signal of signals) process.on(signal, pass);
  try {
    const stoppingAt = now();
    say("Stopping the factory. New starts are closed.");
    stop(launcher.pid);
    let held = await untilStopped().catch((error: unknown) => {
      throw new Refused(
        `The factory did not stop in time. It was not forced, and its version is unchanged. ${why(error)}`,
      );
    });
    // Between this moment and the next start no ticket can start.
    const stoppedAt = now();
    if (recordedLauncher(home)) {
      held.close();
      throw new Refused(`The factory ended without a clean stop. Its version is unchanged. ${again}`);
    }
    try {
      requireClear(home);
    } catch (error) {
      held.close();
      throw new Refused(`The factory is stopped, and its version is unchanged. ${why(error)}`);
    }
    let saved = "";
    let changed = false;
    let failed = "";
    let running: Started;
    try {
      try {
        if (backup) saved = ` The database from before the update is in the Docker volume ${await backup()}.`;
        changed = true;
        await change(to);
      } finally {
        held.close();
      }
      running = await bring("1");
    } catch (error) {
      failed = `The new version ${to.slice(0, 12)} did not start: ${why(error)}`;
      say(failed);
      if (interrupted) throw new Refused(`The factory is stopped.${saved} ${again}`);
      // The previous version can't use a changed database, and what a worker did since can't be taken back.
      if (backup && factory?.migrating())
        throw new Refused(
          "It had begun to change the database, so the previous version can't be trusted with it. " +
            `The factory is stopped, and no ticket was cancelled.${saved} ` +
            "Put the reason above right. Then start the new version with: pnpm factory:up",
        );
      // The trial API may have reported success. Rollback itself can be interrupted.
      recordFailure(failed);
      say(`Going back to ${from.slice(0, 12)}.`);
      try {
        held = await untilStopped();
        try {
          if (changed) await change(from);
        } finally {
          held.close();
        }
        running = await bring("rollback");
      } catch (error) {
        throw new Refused(
          `The previous version did not start either: ${why(error)}\n` +
            `The factory is stopped, and no ticket was cancelled.${saved} Put this right. ${again}`,
        );
      }
    }
    if (!handBack) command.close();
    const closed = running.closed();
    const seconds = Math.ceil((now() - stoppingAt) / 1000);
    say(
      `${failed ? "The previous version runs again" : "The new version runs"}, ${(failed ? from : to).slice(0, 12)}. ` +
        `The factory was down for ${seconds} s.${saved}` +
        (closed.length ? ` New tickets stay closed for now in ${closed.join(", ")}. The start says why.` : ""),
    );
    if (handBack) {
      running.kill("SIGTERM");
      const { code } = await running.ended;
      if (failed) recordFailure(`${failed} The previous version started again.`);
      return interrupted ? 1 : code;
    }
    let lost: string[] = [];
    const ended = await Promise.race([running.ended, limit(LOOK_AFTER_MS).then(() => undefined)]);
    if (!ended) {
      let unchecked = open;
      try {
        const { ready, served } = readiness();
        lost = ranBefore.filter((id) => !ready.includes(id) || running.closed().includes(id));
        if (lost.length)
          say(
            `The update is not complete: ${lost.join(", ")} ran before the update and takes no new tickets now. See above why.`,
          );
        const after = new Map((await tickets(home)).map((ticket) => [ticket.status.itemId, ticket]));
        const known = new Set<string>(listed.map(({ status }) => status.itemId));
        // One can have started after the look at its page and before the stop.
        const late = [...after.values()].filter(
          ({ status, startedAt }) => !known.has(status.itemId) && Date.parse(startedAt) < stoppedAt,
        );
        for (const seen of [...open, ...late]) {
          const reason = heldBack(seen, after.get(seen.status.itemId), ready, now());
          say(`Ticket ${seen.ticket.key} ${reason ? `does not go on. ${reason}` : "goes on."}`);
        }
        unchecked = [];
        // One that started late in a project that isn't served any more is only in the database.
        const stored = await storedTickets(home, root, env, run, system);
        const unlisted = stored.filter(({ projectId, itemId }) => !served.includes(projectId) && !known.has(itemId));
        for (const { projectId, itemId } of unlisted)
          say(`The ticket with the item ID ${itemId} does not go on. ${notRunning(projectId)}`);
        if (!open.length && !late.length && !unlisted.length) say("No ticket was open.");
      } catch (error) {
        const keys = unchecked.map(({ ticket }) => ticket.key).join(", ");
        say(`Could not check every open ticket${keys && ` (${keys})`}. ${why(error)}`);
      }
    }
    const { code } = await running.ended;
    return failed || lost.length ? 1 : code;
  } finally {
    for (const signal of signals) process.off(signal, pass);
  }
}
