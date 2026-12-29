// Setup without a database and without GitHub. GitHub gives the answer about the branch's rules that MERGE_RULE holds.
import { afterEach, mock } from "bun:test";
import * as github from "@acharapakha/factory-connectors/github";
import * as projects from "@acharapakha/factory-features/projects/api";
import * as db from "@acharapakha/factory-platform-db";
import * as provision from "@acharapakha/factory-platform-db/provision";

afterEach(() => {
  mock.restore();
});

const closed = { close: async () => {} };

mock.module("@acharapakha/factory-connectors/github", {
  exports: {
    ...github,
    githubEntry: {
      ...github.githubEntry,
      open: () => ({
        mergeRule: async () => JSON.parse(process.env.MERGE_RULE ?? ""),
        dispose: async () => {},
      }),
    },
  },
});
mock.module("@acharapakha/factory-features/projects/api", { exports: { ...projects, setUpProject: async () => {} } });
mock.module("@acharapakha/factory-platform-db", {
  exports: { ...db, readiness: () => ({ ...closed, selfCheck: async () => true }) },
});
mock.module("@acharapakha/factory-platform-db/provision", {
  exports: { ...provision, openDirectory: () => closed, openSetupRepositories: () => closed },
});
