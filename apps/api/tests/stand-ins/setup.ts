import { mock, spyOn } from "bun:test";
import { githubEntry, type MergeRule } from "@acharapakha/factory-connectors/github";
import * as projects from "@acharapakha/factory-features/projects/api";
import * as db from "@acharapakha/factory-platform-db";
import * as provision from "@acharapakha/factory-platform-db/provision";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { fixtureCleanups } from "../fixtures/folder.ts";

const closed = { close: async () => {} };

export function standInSetup(mergeRule: () => CodeHostResult<MergeRule>) {
  const originalOpen = githubEntry.open;
  const open = spyOn(githubEntry, "open").mockImplementation((...args) => ({
    ...originalOpen(...args),
    mergeRule: async () => mergeRule(),
  }));
  const original = {
    setUpProject: projects.setUpProject,
    readiness: db.readiness,
    openDirectory: provision.openDirectory,
    openSetupRepositories: provision.openSetupRepositories,
  };
  mock.module("@acharapakha/factory-features/projects/api", () => ({ setUpProject: async () => {} }));
  mock.module("@acharapakha/factory-platform-db", () => ({
    readiness: () => ({ ...closed, selfCheck: async () => true }),
  }));
  mock.module("@acharapakha/factory-platform-db/provision", () => ({
    openDirectory: () => closed,
    openSetupRepositories: () => closed,
  }));
  fixtureCleanups.push(() => {
    open.mockRestore();
    mock.module("@acharapakha/factory-features/projects/api", () => ({ setUpProject: original.setUpProject }));
    mock.module("@acharapakha/factory-platform-db", () => ({ readiness: original.readiness }));
    mock.module("@acharapakha/factory-platform-db/provision", () => ({
      openDirectory: original.openDirectory,
      openSetupRepositories: original.openSetupRepositories,
    }));
  });
}
