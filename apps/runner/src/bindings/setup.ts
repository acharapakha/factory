import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ProjectEnvironment, setupProposal } from "@acharapakha/factory-features/projects/activities/host";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";

async function saved(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
}

async function publish(path: string, text: string) {
  const temp = `${path}.${randomUUID()}`;
  try {
    await writeFile(temp, text, { flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function projectSetup(host: SessionHostOptions, environment: ProjectEnvironment | undefined) {
  const path = join(host.root, "setup.dockerfile");
  const setup =
    environment &&
    setupProposal(environment, {
      projectId: host.projectId,
      saved: () => saved(path),
      publish: (text) => publish(path, text),
      ask: async (question, signal) => host.ask?.(question, 60_000, signal),
    });
  if (!setup) await rm(path, { force: true });
  return setup;
}
