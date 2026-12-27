// Removes what a killed runner left of projects that get no runner now. A runner does the same for its own project.
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { formats } from "@acharapakha/factory-contracts";
import {
  CLEAN_UP_MS,
  holdHost,
  hostClean,
  leftByOther,
  recoverHost,
} from "@acharapakha/factory-features/session/activities/host";
import type { EngineSettings } from "./runner.ts";
import { hostContainers } from "./session.ts";
import { recoverReproductions } from "./test-runner.ts";

/**
 * Goes through the projects one by one and never waits for a runner. A container is removed only by the marker that
 * its runner wrote into this data folder, under the lock that every runner holds. Any other one is only named: another
 * factory on this machine can use the same label. `served` are the projects whose own runner looks after them.
 */
export async function cleanUp(
  settings: EngineSettings,
  hostId: string,
  served: readonly string[],
  report: (line: string) => void,
) {
  const { dataRoot } = settings;
  const { containers, proxy } = await hostContainers(settings, hostId);
  const listed = await containers.listManaged({ kind: "sandbox" });
  if (!listed.ok) throw new Error("Docker does not answer, so what a killed runner left stays until the next start");
  const rootOf = (id: string) => join(dataRoot, id, "host");
  const marked: string[] = [];
  for (const id of await readdir(dataRoot))
    if (formats.uuid(id) && existsSync(rootOf(id)) && !(await hostClean(rootOf(id)))) marked.push(id);

  async function recover(projectId: string) {
    const root = rootOf(projectId);
    const other = await leftByOther(root, hostId);
    if (other !== undefined) {
      report(
        `Project ${projectId}: its last run belongs to host ${other}, so nothing of it was removed. ` +
          "Start the factory with that run's ports to have it removed.",
      );
      return;
    }
    await recoverReproductions(containers, dataRoot, projectId, hostId);
    await recoverHost({
      root,
      projectId,
      containers,
      workspace: workspaceClone({ dataRoot }),
      ...(proxy && { proxy }),
      report: (code, next) => report(`Project ${projectId}: ${code}${next ? `. ${next}` : ""}`),
    });
    report(`Project ${projectId} gets no runner now. What its last run left was removed.`);
  }

  async function nameTheRest(projectId: string) {
    const found = await containers.listManaged({ projectId });
    if (!found.ok) return;
    for (const { name, kind, createdAtMs, labels } of found.value.containers) {
      if (kind !== "sandbox") continue;
      const network = found.value.networks.find((n) => n.labels["factory.run_id"] === labels["factory.run_id"]);
      const since = new Date(createdAtMs);
      const at = Number.isNaN(since.valueOf()) ? "an unknown time" : `${since.toISOString().slice(0, 16)}Z`;
      report(
        `Container ${name} of project ${projectId} exists since ${at}, and this factory can't tell whose it is. ` +
          "If no other factory on this machine uses it, remove it with: " +
          `docker rm -f ${name}${network ? ` && docker network rm ${network.name}` : ""}`,
      );
    }
  }

  for (const id of new Set([...marked, ...listed.value.containers.map(({ projectId }) => projectId)])) {
    if (served.includes(id)) continue;
    // Without a host folder no runner of this factory ever worked on it.
    if (!formats.uuid(id) || !existsSync(rootOf(id))) {
      await nameTheRest(id);
      continue;
    }
    const lock = await holdHost(rootOf(id), "the clean-up");
    if ("heldBy" in lock) {
      report(`Project ${id} is used by ${lock.heldBy}, so nothing of it was removed.`);
      continue;
    }
    const over = new AbortController();
    const work = async () => {
      try {
        if (!(await hostClean(rootOf(id)))) await recover(id);
      } catch {
        report(`Not everything that the last run of project ${id} left could be removed. The next start tries again.`);
        return;
      }
      await nameTheRest(id);
    };
    const late = pause(CLEAN_UP_MS, true, { signal: over.signal }).catch(() => false);
    // The caller ends the process. That stops the call under way and only then gives the lock back.
    if (await Promise.race([work().then(() => false), late]))
      throw new Error(`Cleaning up project ${id} took too long. The next start tries again`);
    over.abort();
    lock.release();
  }
}
