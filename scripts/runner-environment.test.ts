import { expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectImages } from "../apps/runner/src/bindings/environment.ts";
import { err, ok } from "../packages/contracts/kernel/src/index.ts";
import { requestEnvironment } from "../packages/features/session/src/activities/host/index.ts";
import { email, fixtureHost, hash } from "../packages/features/session/tests/host-fixture.ts";

// Why: neither a build nor a commands-only start may use unchecked project text.
it("checks each project once and refuses every start without quoting unsafe text", async () => {
  await using cleanup = new AsyncDisposableStack();
  const image = `sandbox-base@${hash("base")}`;
  const target = { itemId: "work", repository: "repo", baseRevision: "a".repeat(40) };
  for (const fields of [
    { commands: { test: `echo ${email.toUpperCase()}` } },
    { instructions: "RUN echo private-token" },
    { commands: { install: "scan fails" } },
    { commands: { test: "make test" } },
  ]) {
    const { root, options } = fixtureHost(undefined, undefined, undefined, cleanup);
    const log: string[] = [];
    const images = projectImages(
      { image, dockerSocket: "/unused", environment: { run: "container", ...fields } },
      root,
      { readLaunch: async () => expect.unreachable() },
      () => expect.unreachable(),
      (line) => log.push(line),
    );
    let scans = 0;
    await images.serve(
      { ...options, image },
      {
        async scan(bytes) {
          scans++;
          const text = Buffer.from(bytes).toString();
          if (text.includes("scan fails")) return err({ kind: "report-malformed" } as const);
          if (text.includes("private-token"))
            return ok([
              { kind: "rule" as const, rule: "token", startLine: 1, startColumn: 10, endLine: 1, endColumn: 22 },
            ]);
          return ok([]);
        },
      },
      "runner-key",
      cleanup,
    );
    const ready = fields.commands?.test === "make test";
    expect(await requestEnvironment(root, target)).toBe(ready);
    expect(await requestEnvironment(root, target)).toBe(ready);
    expect(scans).toBe(1);
    if (!ready) {
      expect(log).toEqual(["Take the secret out of the environment block of the project file and restart the runner."]);
    }
  }
});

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
