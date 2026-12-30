import { expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectImages } from "../apps/runner/src/bindings/environment.ts";
import { err, ok } from "../packages/contracts/kernel/src/index.ts";
import { environmentFailure, requestEnvironment } from "../packages/features/session/src/activities/host/index.ts";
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

async function buildFixture(cleanup: AsyncDisposableStack, action: "build" | "pull" = "build") {
  const { root, options, workspace } = fixtureHost(undefined, undefined, undefined, cleanup);
  const target = { itemId: "work", repository: "repo", baseRevision: "a".repeat(40) };
  const image = `sandbox-base@${hash("base")}`;
  const log: string[] = [];
  let output: string | undefined;
  options.proxy = { containerId: "proxy", settingsFile: join(root, "proxy.json") };
  options.progress = (line) => log.push(line);
  const images = projectImages(
    { image, dockerSocket: "/unused", environment: { run: "container", image: "debian" } },
    root,
    { readLaunch: async () => expect.unreachable() },
    () => expect.unreachable(),
    (line) => log.push(line),
    async ([command]) => {
      if (command === "network")
        return {
          code: 0,
          output: JSON.stringify([
            {
              Driver: "bridge",
              Internal: true,
              EnableIPv6: false,
              Options: { "com.docker.network.bridge.gateway_mode_ipv4": "isolated" },
              Containers: { proxy: { IPv4Address: "172.19.0.2/16" } },
            },
          ]),
        };
      if (action === "pull" && command === "image") return { code: 1, output: "No such image: debian" };
      if (command === action && output !== undefined) return { code: 1, output };
      return { code: 0, output: JSON.stringify([{ Id: hash("base"), Config: {}, RepoDigests: [image] }]) };
    },
  );
  await images.serve(
    options,
    {
      async scan(bytes) {
        const text = Buffer.from(bytes).toString();
        if (text.includes("unavailable")) return err({ kind: "report-malformed" } as const);
        return ok(
          text.includes("pattern")
            ? [{ kind: "rule" as const, rule: "token", startLine: 1, startColumn: 1, endLine: 1, endColumn: 8 }]
            : [],
        );
      },
    },
    "runner-key",
    cleanup,
  );
  async function start(failure?: string, hosts: readonly string[] | "any" = ["open.example"]) {
    options.repository = async () => ({ path: workspace, hosts });
    output = failure;
    mkdirSync(workspace, { recursive: true });
    return requestEnvironment(root, target);
  }
  return { start, root, target, log };
}

it("reports a failed Docker pull without suggesting a sandbox grant for the registry", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { start, root, target } = await buildFixture(cleanup, "pull");
  const error = 'Get "https://registry-1.docker.io/v2/": timeout';
  expect(await start(error)).toBe(false);
  const report = await environmentFailure(root, target.itemId);
  expect(report).toContain(error);
  expect(report).not.toContain("allowedHosts");
});

it("keeps existing grants in the suggested edit for a failed build step", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { start, root, target, log } = await buildFixture(cleanup);
  expect(await start("Step 2/3 : RUN install\nhttps://open.example/pkg https://closed.example/pkg")).toBe(false);
  const edit = "allowedHosts: [open.example, closed.example]";
  expect(await environmentFailure(root, target.itemId)).toContain(edit);
  expect(log.join(" ")).toContain(edit);
});

// Why: readers need the failed step even when its output scrolls away, without leaking a secret or a past refusal.
it("keeps only checked build output for the refused item", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { start, root, target, log } = await buildFixture(cleanup);
  const step = "Step 2/3 : RUN install";
  const tail = Array.from({ length: 19 }, (_, i) => `line ${i}`);
  const output = [
    "Step 1/3 : FROM base",
    step,
    "old",
    ...tail,
    "\u001b[31mfailed\r\u202e https://open.example/pkg https://closed.example/pkg",
  ].join("\n");
  expect(await start(output, "any")).toBe(false);
  const report = await environmentFailure(root, target.itemId);
  expect(report).not.toContain("is not allowed");
  expect(report).toContain(step);
  expect(report).toContain(tail.join("\n"));
  expect(report).toContain("failed https://open.example/pkg");
  expect(report).not.toContain("old");
  expect(await environmentFailure(root, "another")).toBeUndefined();
  for (const secret of ["runner-key", "pattern", "unavailable"]) {
    const unsafe = `Step 1/2 : RUN echo ${secret}\n${"noise\n".repeat(24)}https://hidden.example`;
    expect(await start(unsafe)).toBe(false);
    expect(await environmentFailure(root, target.itemId)).toMatch(/^Project build output withheld/);
    expect(log.join(" ")).not.toContain("hidden.example");
  }
  expect(await start()).toBe(true);
  expect(await environmentFailure(root, target.itemId)).toBeUndefined();
});
