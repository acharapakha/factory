// Run from the installed checkout. Only its migration program knows the exact schema in use.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { type ProjectId, validateCommandId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { createClient } from "../../packages/contracts/src/sdk.ts";
import {
  ADMISSION_WARNING,
  addresses,
  databaseEnv,
  localProjects,
  onlyStart,
  outsideWork,
  type Places,
  places,
  previousStart,
  Refused,
  readStack,
  type Stack,
} from "./factory.ts";
import { directory } from "./launch.ts";
import {
  checkLauncher,
  clearAdditionHold,
  freezeUpdate,
  type MaintenanceSystem,
  offline,
  onlyMaintenance,
  projectFiles,
  requireClear,
  selected,
  waitForAdditions,
} from "./maintenance.ts";
import { failedWithoutWork, finishAddition, verifiedStorage } from "./recovery.ts";

const run = promisify(execFile);
const hour = 3_600_000;

const call = { timeoutMs: 15_000 };
const limits = { timeout: 30_000, maxBuffer: 1 << 24 };

type Owner = { baseUrl: string; token: string };

/** A lost reply can mean the command committed. Only the subsequent read counts. */
async function change(owner: Owner, projects: readonly string[], draining: boolean) {
  await Promise.all(
    projects.map(async (projectId) => {
      const client = createClient({ ...owner, projectId });
      const commandId = randomUUID();
      if (!validateCommandId(commandId)) throw new Refused("Invalid command ID.");
      await client
        .drainAdmission(
          {
            commandId,
            schemaId: "urn:factory:intake:DrainAdmission:1",
            payload: { draining },
          },
          call,
        )
        .catch(() => {});
    }),
  );
  return admission(owner, projects, draining);
}

/** Reopening is per project too. If only some reopened, try to leave the whole installation closed. */
export async function reopen(owner: Owner, projects: readonly string[]) {
  try {
    await change(owner, projects, false);
  } catch {
    try {
      await change(owner, projects, true);
    } catch {
      throw new Refused(ADMISSION_WARNING);
    }
    throw new Refused("Could not reopen every project. New starts remain closed.");
  }
}

async function admission(owner: Owner, projects: readonly string[], draining: boolean) {
  return Promise.all(
    projects.map(async (projectId) => {
      const current = await createClient({ ...owner, projectId }).getAdmission(call);
      if (current.projectId !== projectId || current.draining !== draining)
        throw new Refused(`Admission for ${projectId} is not ${draining ? "closed" : "open"}.`);
      return current;
    }),
  );
}

const outstanding = ["intakes", "items", "runs", "deliveries", "turns", "approvals", "effects"] as const;
type Project = { projectId: ProjectId; lifecycle: string; effects: { state: string; stepTags: unknown[] }[] } & Record<
  (typeof outstanding)[number] | "stepIds" | "endedItemIds" | "endedRunIds" | "endedStepIds",
  unknown[]
>;

/** Also used after stopping the old API. A start on a build without drains can race even the last read. */
export async function blockers(
  at: Places,
  stack: Stack,
  served: readonly string[],
  history: readonly string[] = [],
  execute: UpdateRun = run,
  inspect?: MaintenanceSystem["inspect"],
) {
  const { stdout } = await execute(process.execPath, ["apps/migrate/src/main.ts", "inventory"], {
    env: databaseEnv(at, stack),
    ...limits,
  }).catch(() => {
    throw new Refused(
      "The installed build's inventory command failed. A build without it must first update to one that has it.",
    );
  });
  const { found, current } = inventoryBlockers(stdout, served, history);
  if (found.length) return found;
  const failed = new Set(current.filter(failedWithoutWork).map((p) => p.projectId));
  return outsideWork(at, stack, current, inspect, (id) => failed.has(id));
}

export function inventoryBlockers(stdout: string, served: readonly string[], history: readonly string[] = []) {
  const { state, projects }: { state: string; projects: Project[] } = JSON.parse(stdout);
  if (state !== "complete" || !served.every((id) => projects.some((p) => p.projectId === id)))
    throw new Refused("The installed inventory is incomplete.");
  if (history.some((id) => !projects.some((p) => p.projectId === id && p.lifecycle === "archived")))
    throw new Refused("A project served only for history is not archived.");
  const current = projects.filter((p) => p.lifecycle !== "archived");
  const found: string[] = [];
  for (const project of current) {
    const { projectId } = project;
    if (!validateProjectId(projectId)) throw new Refused("Invalid project in the inventory.");
    if (project.lifecycle === "provisioning") throw new Refused(`${projectId} provisioning. ${finishAddition}`);
    for (const name of outstanding) {
      const rows = project[name];
      if (!Array.isArray(rows)) throw new Refused("The installed inventory is incomplete.");
      // Send-back leaves the earlier plan in storage. With no pending step or invocation it holds no claim.
      const count =
        name === "effects"
          ? project.effects.filter((effect) => effect.state !== "planned" || effect.stepTags.length !== 0).length
          : rows.length;
      // No worker runs to finish it, so waiting would never end.
      if (count && project.lifecycle === "suspended")
        throw new Refused(
          `Project ${projectId} is stopped and still has ${name}: ${count}. Start it: project start ${projectId}. ` +
            "If an update has closed admission, abort the update first.",
        );
      if (count) found.push(`${projectId} ${name}: ${count}`);
    }
  }
  return { found, current };
}

/** Leave the old build in charge, including on timeout. An explicit abort must not be undone by the next poll. */
export async function waitForUpdate(
  owner: Owner | undefined,
  projects: readonly string[],
  inspect: () => Promise<string[]>,
  withinMs = hour,
  home?: Places,
  system: MaintenanceSystem = {},
) {
  const now = system.now ?? Date.now;
  const end = now() + withinMs;
  if (home) requireClear(home);
  let gates = owner ? await change(owner, projects, true) : [];
  for (;;) {
    if (home) requireClear(home);
    const active = gates.flatMap((gate) => gate.activeItemIds);
    let pending = active.length ? active : await inspect();
    if (!pending.length && owner) {
      // Reopening and draining again can leave work behind even after the new item ends.
      const before = gates;
      gates = await admission(owner, projects, true);
      if (gates.some((gate, i) => gate.revision !== before[i]?.revision)) {
        if (now() >= end) throw new Refused("Update timed out. Admission changed during inspection.");
        continue;
      }
      pending = gates.flatMap((gate) => gate.activeItemIds);
    }
    if (!pending.length) {
      if (home) requireClear(home);
      return;
    }
    const remaining = end - now();
    if (remaining <= 0) throw new Refused(`Update timed out. Still waiting for ${pending.join(", ")}.`);
    (system.output ?? console).error(`Waiting for ${pending.join(", ")}.`);
    await (system.sleep ?? pause)(Math.min(remaining, 30_000));
    if (owner) gates = await admission(owner, projects, true);
  }
}

/** The installed API can serve fewer projects than have files. Name them in FACTORY_PROJECTS then. */
export function servedProjects(at: Places, env: NodeJS.ProcessEnv, local: readonly string[]) {
  const projects = env.FACTORY_PROJECTS?.split(",").map((id) => id.trim()) ?? [...local];
  if (
    !(local.length
      ? projects.some((id) => local.includes(id))
      : lstatSync(join(at.home, "installation.json"), { throwIfNoEntry: false })) ||
    !projects.every(validateProjectId) ||
    new Set(projects).size !== projects.length
  )
    throw new Refused("Check FACTORY_PROJECTS and the project files.");
  return projects;
}

type UpdateRun = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; cwd?: string; timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

export async function updateCommand(
  args: string[],
  env: NodeJS.ProcessEnv,
  system: MaintenanceSystem & { run?: UpdateRun } = {},
) {
  const execute = system.run ?? run;
  const now = system.now ?? Date.now;
  const [action, ...command] = args;
  if (!action || !["drain", "legacy", "stopped", "abort"].includes(action) || (command.length && action !== "stopped"))
    throw new Refused("Usage: update.ts drain|legacy|stopped [COMMAND [ARG...]]|abort");
  const home = places(undefined, env);
  if (command.length) return offline(home, env, command, "update", { ...system, inventory: execute });
  using _command = onlyMaintenance(home, system.openLock);
  using _held = action === "stopped" ? onlyStart(home) : undefined;
  const until = now() + hour;
  if (action === "drain") requireClear(home);
  const launcher = action === "drain" ? await waitForAdditions(home, "update", until, system) : undefined;
  // An unfinished addition must not keep the owner from opening admission again.
  const files =
    action === "abort"
      ? (await localProjects(home, env)).map(({ projectId }) => projectId)
      : await projectFiles(home, env, action === "stopped");
  const projects = servedProjects(home, env, files);
  let owner: Owner | undefined;
  const history: string[] = [];
  if (action === "abort" || action === "drain") {
    requireClear(home);
    owner = { baseUrl: `http://127.0.0.1:${addresses(env).api}`, token: env.FACTORY_TOKEN ?? "" };
    const { authorizedChoices } = await createClient(owner).getCapabilities(call);
    const mismatch = () =>
      new Refused(
        `This login sees these projects in the running factory: ${authorizedChoices.join(", ") || "none"}. ` +
          `Expected were: ${projects.join(", ")}. If only an archived or suspended project is missing, run this again ` +
          `with FACTORY_PROJECTS=${authorizedChoices.join(",")}. Otherwise use the login of an owner who sees all.`,
      );
    if (!projects.every((id) => authorizedChoices.includes(id))) throw mismatch();
    // A project can remain readable after its file was removed or replaced.
    for (const projectId of authorizedChoices) {
      const { operations } = await createClient({ ...owner, projectId }).getProjectCapabilities(call);
      if (!operations.includes("DrainAdmission") && operations.includes("GetAdmission")) {
        history.push(projectId);
        if (!projects.includes(projectId)) projects.push(projectId);
      } else if (!projects.includes(projectId)) throw mismatch();
    }
  }
  const writable = projects.filter((id) => !history.includes(id));
  const abort = async (owner: Owner) => {
    requireClear(home);
    if (writable.length) await reopen(owner, writable);
    requireClear(home);
    clearAdditionHold(home);
    (system.output ?? console).log(
      writable.length ? "Admission is open." : "Every project is archived. There was nothing to reopen.",
    );
  };
  if (action === "abort" && owner && projects.length && !history.length) return abort(owner);
  const { at, env: chosen, config: managed } = selected(home, env, "deploy/local", system.docker);
  if (action === "stopped") {
    const found = await (system.previousStart ?? previousStart)(at, env, "stopped");
    if (found.length) throw new Refused(found.join("\n"));
  }
  const { FACTORY_TOKEN: _token, ...settings } = chosen;
  const config =
    managed ??
    (
      await execute("docker", ["compose", "config", "--format", "json"], {
        cwd: "deploy/local",
        env: settings,
        ...limits,
      })
    ).stdout;
  const stack = readStack(config);
  if (owner && (action === "abort" || !writable.length)) {
    if (managed) verifiedStorage(at, managed, settings, "running", system.docker);
    const states = await (system.directory ?? directory)(databaseEnv(at, stack));
    if (history.some((id) => states.get(id)?.lifecycle !== "archived"))
      throw new Refused("A project served only for history is not archived.");
    const others = [...states].flatMap(([id, { lifecycle }]) =>
      lifecycle === "archived" ? [] : [`${id} ${lifecycle}`],
    );
    if (!writable.length && (!states.size || others.length))
      throw new Refused(
        `This login sees no project whose admission can change. Not archived: ${others.join(", ") || "unknown"}. ` +
          "Use the login of an owner who sees all, and put the project files back.",
      );
    if (action === "abort") return abort(owner);
  }
  if (action === "drain") freezeUpdate(home, files);
  await waitForUpdate(
    owner,
    writable,
    () => {
      if (managed) verifiedStorage(at, managed, settings, "running", system.docker);
      return blockers(at, stack, projects, history, execute, system.inspect);
    },
    action === "stopped" ? 0 : Math.max(0, until - now()),
    home,
    system,
  );
  if (launcher) await (system.checkLauncher ?? checkLauncher)(home, launcher);
}

if (import.meta.main) {
  void updateCommand(process.argv.slice(2), process.env).catch((error: unknown) => {
    console.error(error instanceof Refused ? error.message : "Could not verify admission or outstanding work.");
    process.exitCode = 1;
  });
}
