import { afterEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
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
  const buildStatus = async () =>
    parseEnvironmentBuild(await readFile(join(root, environmentBuildFile), "utf8"), "saved");
  const failure = "Failed step — Step 2/5 : RUN false\nExited with status 1.";
  const reached = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let current = target;
  let repaired = false;
  let builds = 0;
  await using _broken = await serveEnvironments(
    host,
    "",
    async () => {
      builds++;
      if (repaired) return image;
      reached.resolve();
      await finish.promise;
      return { failure };
    },
    { revision: "saved", current: async () => true, target: async () => current },
  );
  const check = requestEnvironment(root, target);
  await reached.promise;
  const admission = requestEnvironment(root, request);
  try {
    expect(await buildStatus()).toMatchObject({ baseRevision: target.baseRevision, status: { state: "building" } });
  } finally {
    finish.resolve();
  }
  expect(await check).toBe(false);
  expect(await buildStatus()).toMatchObject({ status: { state: "failed", untrustedOutput: failure } });
  expect(await admission).toBe(false);
  expect(builds).toBe(1);
  expect(await ticketEnvironment(root, request.itemId)).toBeUndefined();
  repaired = true;
  current = { ...target, baseRevision: "b".repeat(40) };
  expect(await requestEnvironment(root, current)).toBe(true);
  expect(await buildStatus()).toMatchObject({ baseRevision: current.baseRevision, status: { state: "built" } });
  expect(await requestEnvironment(root, { ...current, itemId: request.itemId })).toBe(true);
  const pin = await ticketEnvironment(root, request.itemId);
  expect(pin).toMatchObject({ image });
  expect(builds).toBe(2);
  expect(await requestEnvironment(root, target)).toBe(false);
  expect(await buildStatus()).toMatchObject({ baseRevision: current.baseRevision, status: { state: "built" } });

  repaired = false;
  current = { ...target, baseRevision: "c".repeat(40) };
  expect(await requestEnvironment(root, { ...current, itemId: "another" })).toBe(false);
  expect(await buildStatus()).toMatchObject({ baseRevision: current.baseRevision, status: { state: "failed" } });
  expect(await ticketEnvironment(root, request.itemId)).toEqual(pin);
});
