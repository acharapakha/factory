import { afterEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  environmentBuildFile,
  parseEnvironmentBuild,
  requestEnvironment,
  serveEnvironments,
  ticketEnvironment,
} from "../src/activities/host/index.ts";
import { closeHostFixtures, fixtureHost } from "./host-fixture.ts";

afterEach(closeHostFixtures);

it("checks a saved build before ticket admission and admits after a repaired build", async () => {
  const { options, root } = fixtureHost();
  const image = `sandbox@sha256:${"a".repeat(64)}`;
  const host = { ...options, image, proxy: { containerId: "proxy", settingsFile: join(root, "proxy.json") } };
  const target = { repository: "repo", baseRevision: "a".repeat(40) };
  const request = { ...target, itemId: "work" };
  const buildStatus = async (revision: string) =>
    parseEnvironmentBuild(await readFile(join(root, environmentBuildFile), "utf8"), revision);
  const failure = "Failed step — Step 2/5 : RUN false\nExited with status 1.";
  const reached = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const saved = (revision: string) => ({
    revision,
    current: async () => true,
    target: async () => target,
  });
  await using broken = await serveEnvironments(
    host,
    "",
    async () => {
      reached.resolve();
      await finish.promise;
      return { failure };
    },
    saved("broken"),
  );
  await reached.promise;
  try {
    expect(await buildStatus("broken")).toMatchObject({ state: "building" });
  } finally {
    finish.resolve();
  }
  for (let attempt = 0; attempt < 100 && (await buildStatus("broken"))?.state === "building"; attempt++) await pause(5);
  expect(await buildStatus("broken")).toMatchObject({ state: "failed", untrustedOutput: failure });
  expect(await requestEnvironment(root, request)).toBe(false);
  expect(await ticketEnvironment(root, request.itemId)).toBeUndefined();
  await broken[Symbol.asyncDispose]();

  expect(await buildStatus("repaired")).toBeUndefined();
  await using _repaired = await serveEnvironments(host, "", async () => image, saved("repaired"));
  expect(await requestEnvironment(root, request)).toBe(true);
  expect(await buildStatus("repaired")).toMatchObject({ state: "built" });
  expect(await ticketEnvironment(root, request.itemId)).toMatchObject({ image });
});
