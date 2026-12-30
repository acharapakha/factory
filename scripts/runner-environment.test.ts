import { expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectImages } from "../apps/runner/src/bindings/environment.ts";
import { fixtureHost, hash } from "../packages/features/session/tests/host-fixture.ts";

// Why: adding an environment must leave open tickets on the base image, without the new project's commands.
it("uses the factory base only for an absent pin and reports it once per item", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { root, receipt, pins, launch } = fixtureHost(undefined, undefined, undefined, cleanup);
  const image = `sandbox-base@${hash("base")}`;
  const log: string[] = [];
  const itemId = "open";
  const images = projectImages(
    { image, dockerSocket: "/unused", environment: { run: "container", commands: { test: "make test" } } },
    root,
    { readLaunch: async () => ({ ...pins, itemId, receipt, content: launch, profileId: "profile", factoryTools: [] }) },
    () => expect.unreachable(),
    (line) => log.push(line),
  );
  expect((await images.readLaunch(receipt)).environment).toBeUndefined();
  expect(await images.image(itemId)).toBe(image);
  expect(log).toEqual([`Item open has no environment pin. Using the factory base image ${image}.`]);

  const path = (id: string) => join(root, `environment-${hash(id).slice(7)}.json`);
  writeFileSync(path(itemId), "{}");
  await expect(images.readLaunch(receipt)).rejects.toThrow("invalid_environment_pin");
  mkdirSync(path("unreadable"));
  await expect(images.image("unreadable")).rejects.toThrow();
  expect(log).toHaveLength(1);
});
