import { expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectImages } from "../apps/runner/src/bindings/environment.ts";
import { err, ok } from "../packages/contracts/kernel/src/index.ts";
import {
  environmentFailure,
  requestEnvironment,
  ticketEnvironment,
} from "../packages/features/session/src/activities/host/index.ts";
import { email, fixtureHost, hash } from "../packages/features/session/tests/host-fixture.ts";

const fileSays = async () => ({ place: {} });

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
    const { root, options, receipt, pins, launch } = fixtureHost(undefined, undefined, undefined, cleanup);
    const log: string[] = [];
    const images = projectImages(
      { image, dockerSocket: "/unused", environment: { run: "container", ...fields } },
      root,
      {
        readLaunch: async () => ({
          ...pins,
          itemId: target.itemId,
          receipt,
          content: launch,
          profileId: "profile",
          factoryTools: [],
        }),
      },
      () => expect.unreachable(),
      (line) => log.push(line),
      fileSays,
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
    // Why: an open ticket must stop too. Without the commands its change would pass as one that needs no test.
    if (fields.commands?.test && !ready)
      await expect(images.readLaunch(receipt)).rejects.toThrow("project_commands_unchecked");
    if (!ready) {
      expect(log).toEqual(["Take the secret out of the environment block of the project file and restart the runner."]);
    }
  }
});

// Why: preparation on the owner's computer refuses a pinned image, so a pin would stop every ticket.
it("starts a ticket of a project on this computer without a pinned image", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { root, options, receipt, pins, launch } = fixtureHost(undefined, undefined, undefined, cleanup);
  const image = `sandbox-base@${hash("base")}`;
  const target = { itemId: "work", repository: "repo", baseRevision: "a".repeat(40) };
  const images = projectImages(
    {
      image,
      dockerSocket: "/unused",
      environment: { run: "machine", commands: { install: "make deps", build: "make", test: "make test" } },
    },
    root,
    {
      readLaunch: async () => ({
        ...pins,
        itemId: target.itemId,
        receipt,
        content: launch,
        profileId: "profile",
        factoryTools: [],
      }),
    },
    () => expect.unreachable("no image to build or approve"),
    () => expect.unreachable("nothing to report"),
    fileSays,
  );
  await images.serve({ ...options, image }, { scan: async () => ok([]) }, "runner-key", cleanup);
  expect(await requestEnvironment(root, target)).toBe(true);
  expect(await ticketEnvironment(root, target.itemId)).toBeUndefined();
  // A pin from before the project moved to this computer is not used either.
  writeFileSync(join(root, `environment-${hash(target.itemId).slice(7)}.json`), "{}");
  const launched = await images.readLaunch(receipt);
  expect(launched.environment).toBeUndefined();
  // Its agents are told the project's commands all the same.
  expect(launched.brief).toBe(
    "The project file gives these commands.\ninstall: make deps\nbuild: make\ntest: make test",
  );
  // The host runs them itself on a finished commit, but installs nothing.
  expect(launched.checkCommands).toEqual(["make", "make test"]);
});

// Why: the owner confirmed these commands for the Mac. The file's own, and its image, are for the sandbox.
it("gives a ticket that the owner moved to this computer the confirmed commands and no image", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { root, options, receipt, pins, launch } = fixtureHost(undefined, undefined, undefined, cleanup);
  const image = `sandbox-base@${hash("base")}`;
  const moved = { place: "machine" as const, readable: [], commands: { test: "swift test" } };
  const images = projectImages(
    { image, dockerSocket: "/unused", environment: { run: "container", commands: { test: "make test" } } },
    root,
    {
      readLaunch: async () => ({
        ...pins,
        itemId: "work",
        receipt,
        content: launch,
        profileId: "profile",
        factoryTools: [],
      }),
    },
    () => expect.unreachable("no image to build or approve"),
    () => expect.unreachable("nothing to report"),
    async () => ({ place: {}, chosen: moved }),
  );
  await images.serve({ ...options, image }, { scan: async () => ok([]) }, "runner-key", cleanup);
  const launched = await images.readLaunch(receipt);
  expect(launched.environment).toBeUndefined();
  expect(launched.brief).toBe("The owner gives these commands.\ntest: swift test");
  expect(launched.checkCommands).toEqual(["swift test"]);
});

// Why: adding an environment must leave open tickets on the base image. Their changes must pass the commands all the same.
it("uses the factory base only for an absent pin and reports it once per item", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { root, options, receipt, pins, launch } = fixtureHost(undefined, undefined, undefined, cleanup);
  const image = `sandbox-base@${hash("base")}`;
  const log: string[] = [];
  const itemId = "open";
  const images = projectImages(
    { image, dockerSocket: "/unused", environment: { run: "container", commands: { test: "make test" } } },
    root,
    { readLaunch: async () => ({ ...pins, itemId, receipt, content: launch, profileId: "profile", factoryTools: [] }) },
    () => expect.unreachable(),
    (line) => log.push(line),
    fileSays,
  );
  await images.serve({ ...options, image }, { scan: async () => ok([]) }, "runner-key", cleanup);
  const launched = await images.readLaunch(receipt);
  expect(launched.environment).toBeUndefined();
  expect(launched.checkCommands).toEqual(["make test"]);
  expect(await images.image(itemId)).toBe(image);
  expect(log).toEqual([`Item open has no environment pin. Using the factory base image ${image}.`]);

  const path = (id: string) => join(root, `environment-${hash(id).slice(7)}.json`);
  writeFileSync(path(itemId), "{}");
  await expect(images.readLaunch(receipt)).rejects.toThrow("invalid_environment_pin");
  mkdirSync(path("unreadable"));
  await expect(images.image("unreadable")).rejects.toThrow();
  expect(log).toHaveLength(1);
});

async function buildFixture(
  cleanup: AsyncDisposableStack,
  action: "build" | "pull" = "build",
  setup?: { tools: string; instructions?: string; test?: string; answer: (text: string) => string },
) {
  const { root, options, workspace } = fixtureHost(undefined, undefined, undefined, cleanup);
  const target = { itemId: "work", repository: "repo", baseRevision: "a".repeat(40) };
  const image = `sandbox-base@${hash("base")}`;
  const log: string[] = [];
  let output: string | undefined;
  options.proxy = { containerId: "proxy", settingsFile: join(root, "proxy.json") };
  options.progress = (line) => log.push(line);
  const files: string[] = [];
  if (setup) options.ask = async ({ text }) => setup.answer(text);
  const images = projectImages(
    {
      image,
      dockerSocket: "/unused",
      environment: {
        run: "container",
        image: "debian",
        ...(setup && {
          tools: setup.tools,
          commands: { install: "npm ci", build: "make all", test: setup.test ?? "mvn test" },
          ...(setup.instructions && { instructions: setup.instructions }),
        }),
      },
    },
    root,
    { readLaunch: async () => expect.unreachable() },
    () => expect.unreachable(),
    (line) => log.push(line),
    fileSays,
    async ([command], _env, _signal, file) => {
      if (file) files.push(file);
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
      if (command === action && output !== undefined && (!setup || file?.includes("RUN broken")))
        return { code: 1, output };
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
  return { start, root, target, log, files };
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

// Why: the trial image must never admit a ticket, even on a repeated start. Only approved lines can.
it("repairs from the build tail, offers the proposal once and uses the owner's edits", async () => {
  await using cleanup = new AsyncDisposableStack();
  const questions: string[] = [];
  const tools = "Java 25 and Maven";
  const fixture = await buildFixture(cleanup, "build", {
    tools,
    instructions: "ENV OWNER=yes",
    answer(text) {
      questions.push(text);
      return JSON.stringify({
        instructions: [questions.length === 1 ? "RUN broken" : "RUN install"],
        programs: ["java", "mvn"],
      });
    },
  });
  expect(await fixture.start("Step 3/5 : RUN broken\nmissing package")).toBe(false);
  const report = await environmentFailure(fixture.root, fixture.target.itemId);
  if (!report) expect.unreachable();
  const proposal = report.slice(report.indexOf("\n") + 1);
  expect(proposal).toMatch(/^ENV OWNER=yes\n# factory setup /);
  expect(proposal.split("\n")).toContain(
    "# Found java, mvn, npm, make. Versions and completeness were not checked. Read the lines before approving.",
  );
  expect(report).toContain(`factory project change p-1 --approve-setup ${hash(proposal).slice(7, 23)}`);
  const checked =
    "RUN install\nUSER 10001:10001\nRUN command -v java\nRUN command -v mvn\nRUN command -v npm\nRUN command -v make";
  expect(report).toContain(checked);
  expect(fixture.files.some((file) => file.includes(checked))).toBe(true);
  expect(await fixture.start()).toBe(false);
  expect(questions).toHaveLength(2);
  expect(questions[0]).toContain(tools);
  expect(questions[0]).toContain("debian");
  expect(questions[0]).toContain("mvn test");
  expect(questions[1]).toContain("missing package");
  const instructions = proposal.replace("RUN install", "RUN edited");
  const approved = await buildFixture(cleanup, "build", { tools, instructions, answer: () => expect.unreachable() });
  expect(await approved.start()).toBe(true);
  expect(approved.files.some((file) => file.includes("RUN edited"))).toBe(true);
  const stale = await buildFixture(cleanup, "build", {
    tools: "gh",
    instructions,
    answer: () => JSON.stringify({ instructions: [], programs: ["gh"] }),
  });
  expect(await stale.start()).toBe(false);
  expect(stale.files.join(" ")).toContain("ENV OWNER=yes");
  expect(stale.files.join(" ")).not.toContain("RUN edited");
});

it("rejects model checks and shell expressions before building independent program checks", async () => {
  await using cleanup = new AsyncDisposableStack();
  const answers = [{ checks: ["true"] }, { programs: ["java || true"] }, { programs: ["java", "mvn"] }];
  const { start, files } = await buildFixture(cleanup, "build", {
    tools: "Java 25, Maven",
    answer: () => JSON.stringify({ instructions: [], ...answers.shift() }),
  });
  await start();
  expect(answers).toHaveLength(0);
  expect(files.join("\n")).toContain("RUN command -v java\nRUN command -v mvn");
});

it("looks up model names and absolute project commands as the sandbox user", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { start, files } = await buildFixture(cleanup, "build", {
    tools: "Rust",
    test: "/opt/rust/bin/cargo test",
    answer: () => JSON.stringify({ instructions: ["RUN install-rust"], programs: ["cargo"] }),
  });
  await start();
  expect(files.join("\n")).toContain(
    "USER 10001:10001\nRUN command -v cargo\nRUN command -v npm\nRUN command -v make\nRUN command -v /opt/rust/bin/cargo",
  );
});

it("leaves a checkout-relative test command for the mounted repository", async () => {
  await using cleanup = new AsyncDisposableStack();
  const { start, files } = await buildFixture(cleanup, "build", {
    tools: "Java",
    test: "./gradlew test",
    answer: () => JSON.stringify({ instructions: [], programs: ["java"] }),
  });
  await start();
  expect(files.join("\n")).toContain("RUN command -v make");
  expect(files.join("\n")).not.toContain("gradlew");
});

// Why: a blocked package host must be actionable after bounded repairs, without widening the network.
it("ends setup after three attempts with the blocked address and the last build lines", async () => {
  await using cleanup = new AsyncDisposableStack();
  const questions: string[] = [];
  const { start, root, target } = await buildFixture(cleanup, "build", {
    tools: "gh",
    answer(text) {
      questions.push(text);
      return questions.length === 1 ? "bad answer" : JSON.stringify({ instructions: ["RUN broken"], programs: ["gh"] });
    },
  });
  expect(await start("Step 3/7 : RUN broken\nhttps://blocked.example/package\ndownload failed")).toBe(false);
  expect(questions).toHaveLength(3);
  const failure = await environmentFailure(root, target.itemId);
  expect(failure).toContain("3 attempts");
  expect(failure).toContain("allowedHosts: [open.example, blocked.example]");
  expect(failure).toContain("download failed");
});

// Why: neither a failed tool's output nor an encoded model answer may carry secrets across the next boundary.
it("keeps unsafe diagnostics out of repairs and unsafe model text out of builds", async () => {
  await using cleanup = new AsyncDisposableStack();
  const questions: string[] = [];
  const { start, root, target, files } = await buildFixture(cleanup, "build", {
    tools: "gh",
    answer(text) {
      questions.push(text);
      return questions.length === 1
        ? JSON.stringify({ instructions: ["RUN broken"], programs: ["gh"] })
        : '{"instructions":["RUN echo runner\\u002dkey"],"programs":["gh"]}';
    },
  });
  expect(await start("Step 3/7 : RUN broken\nprivate pattern")).toBe(false);
  expect(questions.join(" ")).not.toContain("private pattern");
  expect(files.join(" ")).not.toContain("runner-key");
  expect(await environmentFailure(root, target.itemId)).toContain("secret check");
});
