// Run from the installed checkout. Only its migration program knows the exact schema in use.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { type ProjectId, validateCommandId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { createClient } from "../../packages/contracts/src/sdk.ts";
import { inspectTemporal } from "../../packages/platform/temporal/src/inspection.ts";
import {
  ADMISSION_WARNING,
  addresses,
  databaseEnv,
  localProjects,
  onlyStart,
  type Places,
  places,
  previousStart,
  Refused,
  readStack,
  type Stack,
} from "./factory.ts";
import {
  beginAdditionHold,
  clearAdditionHold,
  offline,
  requireClear,
  selected,
  stoppedProjectFiles,
} from "./maintenance.ts";
import { failedWithoutWork, verifiedStorage } from "./recovery.ts";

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
export async function blockers(at: Places, stack: Stack, served: readonly string[]) {
  const { stdout } = await run(process.execPath, ["apps/migrate/src/main.ts", "inventory"], {
    env: databaseEnv(at, stack),
    ...limits,
  }).catch(() => {
    throw new Refused(
      "The installed build's inventory command failed. A build without it must first update to one that has it.",
    );
  });
  const { state, projects }: { state: string; projects: Project[] } = JSON.parse(stdout);
  if (state !== "complete" || !served.every((id) => projects.some((p) => p.projectId === id)))
    throw new Refused("The installed inventory is incomplete.");
  const found: string[] = [];
  for (const project of projects) {
    const { projectId } = project;
    if (!validateProjectId(projectId)) throw new Refused("Invalid project in the inventory.");
    if (project.lifecycle === "provisioning") found.push(`${projectId} provisioning`);
    for (const name of outstanding) {
      const rows = project[name];
      if (!Array.isArray(rows)) throw new Refused("The installed inventory is incomplete.");
      // Send-back leaves the earlier plan in storage. With no pending step or invocation it holds no claim.
      const count =
        name === "effects"
          ? project.effects.filter((effect) => effect.state !== "planned" || effect.stepTags.length !== 0).length
          : rows.length;
      if (count) found.push(`${projectId} ${name}: ${count}`);
    }
    if (lstatSync(join(at.data, projectId, "host/active.json"), { throwIfNoEntry: false }))
      found.push(`${projectId} host cleanup`);
  }
  if (found.length) return found;
  const signal = AbortSignal.timeout(30_000);
  const inspected = await inspectTemporal(`127.0.0.1:${stack.temporalPort}`, projects, {
    limit: { signal, deadline: Date.now() + 30_000 },
  });
  for (const project of inspected) {
    if (
      project.state === "missing_namespace" &&
      projects.some((row) => row.projectId === project.projectId && failedWithoutWork(row))
    )
      continue;
    if (project.state !== "registered") throw new Refused(`Cannot inspect workflows for ${project.projectId}.`);
    if (project.running.length) found.push(`${project.projectId} running workflows: ${project.running.length}`);
  }
  return found;
}

/** Leave the old build in charge, including on timeout. An explicit abort must not be undone by the next poll. */
export async function waitForUpdate(
  owner: Owner | undefined,
  projects: readonly string[],
  inspect: () => Promise<string[]>,
  withinMs = hour,
  home?: Places,
  checkHold?: () => void,
) {
  const end = Date.now() + withinMs;
  const check = () => {
    if (home) requireClear(home);
    checkHold?.();
  };
  check();
  let gates = owner ? await change(owner, projects, true) : [];
  for (;;) {
    check();
    const active = gates.flatMap((gate) => gate.activeItemIds);
    let pending = active.length ? active : await inspect();
    if (!pending.length && owner) {
      // Reopening and draining again can leave work behind even after the new item ends.
      const before = gates;
      gates = await admission(owner, projects, true);
      if (gates.some((gate, i) => gate.revision !== before[i]?.revision)) {
        if (Date.now() >= end) throw new Refused("Update timed out. Admission changed during inspection.");
        continue;
      }
      pending = gates.flatMap((gate) => gate.activeItemIds);
    }
    if (!pending.length) {
      check();
      return;
    }
    const remaining = end - Date.now();
    if (remaining <= 0) throw new Refused(`Update timed out. Still waiting for ${pending.join(", ")}.`);
    console.error(`Waiting for ${pending.join(", ")}.`);
    await pause(Math.min(remaining, 30_000));
    if (owner) gates = await admission(owner, projects, true);
  }
}

/** The installed API can serve fewer projects than have files. Name them in FACTORY_PROJECTS then. */
export async function servedProjects(at: Places, env: NodeJS.ProcessEnv, files?: readonly string[]) {
  const local = files ?? (await localProjects(at, env)).map(({ projectId }) => projectId);
  const projects = env.FACTORY_PROJECTS?.split(",").map((id) => id.trim()) ?? local;
  if (
    !projects.some((id) => local.includes(id)) ||
    !projects.every(validateProjectId) ||
    new Set(projects).size !== projects.length
  )
    throw new Refused("Check FACTORY_PROJECTS and the project files.");
  return projects;
}

async function main(env: NodeJS.ProcessEnv) {
  const [action, ...command] = process.argv.slice(2);
  if (!action || !["drain", "legacy", "stopped", "abort"].includes(action) || (command.length && action !== "stopped"))
    throw new Refused("Usage: update.ts drain|legacy|stopped [COMMAND [ARG...]]|abort");
  const home = places();
  if (command.length) return offline(home, env, command, "update");
  using _held = action === "stopped" ? onlyStart(home) : undefined;
  const until = Date.now() + hour;
  if (action === "drain") requireClear(home);
  const hold = action === "drain" ? beginAdditionHold(home, "update") : undefined;
  let draining = false;
  using _release = {
    [Symbol.dispose]: () => {
      if (!draining) hold?.[Symbol.dispose]();
    },
  };
  await hold?.wait(until);
  const files =
    action === "stopped"
      ? await stoppedProjectFiles(home, env)
      : hold && (await localProjects(home, env)).map(({ projectId }) => projectId);
  const projects = await servedProjects(home, env, files);
  let owner: Owner | undefined;
  if (action === "abort" || action === "drain") {
    requireClear(home);
    owner = { baseUrl: `http://127.0.0.1:${addresses(env).api}`, token: env.FACTORY_TOKEN ?? "" };
    const { authorizedChoices } = await createClient(owner).getCapabilities(call);
    if (authorizedChoices.length !== projects.length || !authorizedChoices.every((id) => projects.includes(id)))
      throw new Refused(
        `This login sees these projects in the running factory: ${authorizedChoices.join(", ") || "none"}. ` +
          `Expected were: ${projects.join(", ")}. If only an archived or suspended project is missing, run this again ` +
          `with FACTORY_PROJECTS=${authorizedChoices.join(",")}. Otherwise use the login of an owner who sees all.`,
      );
    if (action === "abort") {
      requireClear(home);
      await reopen(owner, projects);
      requireClear(home);
      clearAdditionHold(home, "update");
      console.log("Admission is open.");
      return;
    }
  }
  const { at, env: chosen, config: managed } = selected(home, env, "deploy/local");
  if (action === "stopped") {
    const found = await previousStart(at, env, "stopped");
    if (found.length) throw new Refused(found.join("\n"));
  }
  const { FACTORY_TOKEN: _token, ...settings } = chosen;
  const config =
    managed ??
    (
      await run("docker", ["compose", "config", "--format", "json"], {
        cwd: "deploy/local",
        env: settings,
        ...limits,
      })
    ).stdout;
  const stack = readStack(config);
  if (hold && files) hold.freeze(files);
  draining = true;
  await waitForUpdate(
    owner,
    projects,
    () => {
      if (managed) verifiedStorage(at, managed, settings, "running");
      return blockers(at, stack, projects);
    },
    action === "stopped" ? 0 : Math.max(0, until - Date.now()),
    home,
    hold?.check,
  );
}

if (import.meta.main) {
  void main(process.env).catch((error: unknown) => {
    console.error(error instanceof Refused ? error.message : "Could not verify admission or outstanding work.");
    process.exitCode = 1;
  });
}
