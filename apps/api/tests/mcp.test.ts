import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as scan from "@acharapakha/factory-platform/scan";
import * as db from "@acharapakha/factory-platform-db";
import { closeFixtures } from "./fixtures/folder.ts";
import { runMain } from "./fixtures/main.ts";

const actualOpenScanner = scan.openScanner;
const actualReadiness = db.readiness;
const scanner = "/synthetic/scanner";
const openScanner: typeof scan.openScanner = async (options) =>
  options.binaryPath === scanner
    ? {
        ok: true,
        value: {
          scan: async () => ({ ok: true, value: [] }),
          extractSecret: async () => ({ ok: false, error: { kind: "extraction-refused" } }),
        },
      }
    : actualOpenScanner(options);
const readiness: typeof db.readiness = (...args) => ({
  ...actualReadiness(...args),
  selfCheck: async () => false,
});
mock.module("@acharapakha/factory-platform/scan", () => ({ ...scan, openScanner }));
mock.module("@acharapakha/factory-platform-db", () => ({ ...db, readiness }));
const start = async (env: NodeJS.ProcessEnv) => {
  const { status, stdout, stderr } = await runMain(env);
  return [status, stdout, stderr] as const;
};

describe("mcp", () => {
  const testCleanups: (() => unknown)[] = [];
  afterEach(() => closeFixtures(testCleanups));
  // Why: agents must not lose their tools in silence because one setting was forgotten, nor the runner its answers or the
  // owner the items. A process that stays up without them would look healthy.
  describe("", () => {
    let root: string;
    beforeEach(() => {
      root = realpathSync(mkdtempSync(join(tmpdir(), "factory-mcp-")));
    });
    afterEach(() => {
      if (root !== undefined) rmSync(root, { recursive: true });
    });

    it("the service stops and names the setting its tool server or its runner address lacks", async () => {
      mkdirSync(join(root, "postgres"), { mode: 0o700 });
      writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
      const project = "11111111-aaaa-4111-8111-111111111111";
      const database = { PGHOST: "x", FACTORY_SECRETS_ROOT: root, FACTORY_LOGIN_ROOT: root };
      for (const raw of ["", "bad", [project, project].join(",")]) {
        const [status, , error] = await start({ ...database, FACTORY_ARCHIVED_PROJECTS: raw });
        if (status !== 1) expect.unreachable();
        expect(String(error)).toMatch(/^API stopped. FACTORY_ARCHIVED_PROJECTS /);
      }
      const env = { FACTORY_MCP_PORT: "0", FACTORY_INSTANCE_ID: "local", FACTORY_SECRETS_ROOT: root };
      for (const [change, cause] of [
        [{ FACTORY_API_HOST: " " }, "FACTORY_API_HOST must name a host"],
        [{ FACTORY_API_PORT: "port" }, "FACTORY_API_PORT is not a port"],
        [{ FACTORY_MCP_PORT: "port" }, "FACTORY_MCP_PORT is not a port"],
        [{ FACTORY_INSTANCE_ID: undefined }, "Set FACTORY_INSTANCE_ID to the instance of this service"],
        [
          { FACTORY_SECRETS_ROOT: "/missing" },
          "The database credential is not available in FACTORY_SECRETS_ROOT/postgres/factory_app",
        ],
        [{}, "FACTORY_SCANNER is not available: binary-path-not-absolute"],
        [{ FACTORY_MCP_PORT: undefined, FACTORY_RUNNER_PORT: "port" }, "FACTORY_RUNNER_PORT is not a port"],
        [
          { FACTORY_MCP_PORT: undefined, FACTORY_SECRETS_ROOT: "/missing", PGHOST: "x" },
          "The database credential is not available in FACTORY_SECRETS_ROOT/postgres/factory_app",
        ],
        [{ FACTORY_MCP_PORT: undefined, FACTORY_RUNNER_PORT: "0" }, "FACTORY_PROJECTS must name at least one project"],
        [
          {
            FACTORY_MCP_PORT: undefined,
            FACTORY_RUNNER_PORT: "0",
            FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111,p-2",
          },
          "FACTORY_PROJECTS names an invalid projectId",
        ],
        [
          {
            FACTORY_MCP_PORT: undefined,
            FACTORY_RUNNER_PORT: "0",
            FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111,",
          },
          "FACTORY_PROJECTS names an invalid projectId",
        ],
        [
          {
            FACTORY_MCP_PORT: undefined,
            FACTORY_RUNNER_PORT: "0",
            FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111, 11111111-aaaa-4111-8111-111111111111",
          },
          "FACTORY_PROJECTS names a project more than once",
        ],
        [
          {
            FACTORY_MCP_PORT: undefined,
            FACTORY_RUNNER_PORT: "0",
            FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111",
          },
          "FACTORY_SECRETS_ROOT/runner/key is not available",
        ],
        [
          {
            FACTORY_MCP_PORT: undefined,
            FACTORY_RUNNER_PORT: "0",
            FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111, 22222222-bbbb-4222-8222-222222222222",
          },
          "FACTORY_SECRETS_ROOT/runner/key is not available",
        ],
      ] as const)
        expect(await start({ ...env, ...change })).toStrictEqual([1, "", `API stopped. ${cause}\n`]);
    });
  });

  // Invalid settings would leave a listening API that can never admit a start.
  it("the API refuses empty projects and incomplete or invalid readiness settings", async () => {
    const boot = { FACTORY_BOOT_ID: "11111111-aaaa-4111-8111-111111111111" };
    const file = { FACTORY_READINESS_FILE: "/ready" };
    const env = { PGHOST: "x", FACTORY_SECRETS_ROOT: "/missing" };
    expect(await start({ ...env, FACTORY_PROJECTS: "" })).toStrictEqual([
      1,
      "",
      "API stopped. FACTORY_PROJECTS must name at least one project\n",
    ]);
    for (const change of [
      boot,
      file,
      { ...boot, FACTORY_READINESS_FILE: "ready" },
      { ...file, FACTORY_BOOT_ID: "x" },
    ]) {
      const [status, out, said] = await start({ ...env, ...change });
      expect([status, out]).toStrictEqual([1, ""]);
      expect(String(said)).toMatch(/FACTORY_BOOT_ID.*UUID.*FACTORY_READINESS_FILE.*absolute/);
    }
  });

  // Why: a value too short to match would otherwise refuse every command and tool call.
  describe("", () => {
    let root: string;
    beforeEach(() => {
      root = realpathSync(mkdtempSync(join(tmpdir(), "factory-scan-")));
    });
    afterEach(() => {
      if (root !== undefined) rmSync(root, { recursive: true });
    });

    it("startup names unusable scan settings without printing their values", async () => {
      for (const name of ["runner", "postgres", "logins"]) mkdirSync(join(root, name), { mode: 0o700 });
      writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
      const env = {
        FACTORY_MCP_PORT: "0",
        FACTORY_INSTANCE_ID: "local",
        FACTORY_SECRETS_ROOT: root,
        FACTORY_SCANNER: scanner,
        FACTORY_ACCOUNT_FILE: join(root, "account"),
      };
      const key = join(root, "runner/key");
      const items = {
        FACTORY_MCP_PORT: undefined,
        FACTORY_PROJECTS: "11111111-aaaa-4111-8111-000000000012",
        PGHOST: "127.0.0.1",
        PGPORT: "1",
        FACTORY_LOGIN_ROOT: join(root, "logins"),
      };
      for (const mode of [env, { ...env, ...items }]) {
        const [status, out, said] = await start(mode);
        expect([status, out]).toStrictEqual([1, ""]);
        expect(String(said)).toMatch(/runner\/key is not available/);
      }
      writeFileSync(key, "synthetic-key", { mode: 0o600 });
      for (const [change, why] of [
        [{ FACTORY_ACCOUNT_FILE: undefined }, /FACTORY_ACCOUNT_FILE/],
        [{ FACTORY_ACCOUNT_FILE: "account" }, /FACTORY_ACCOUNT_FILE/],
        [{ FACTORY_SECRETS_ROOT: "relative" }, /FACTORY_SECRETS_ROOT/],
      ] as const) {
        const [status, out, said] = await start({ ...env, ...change });
        expect([status, out]).toStrictEqual([1, ""]);
        expect(String(said)).toMatch(why);
      }
      writeFileSync(join(root, "postgres/factory_app"), "tiny");
      expect(String((await start(env))[2])).toMatch(/postgres\/factory_app.*at least 8 bytes/);
      writeFileSync(join(root, "postgres/factory_app"), "password");
      writeFileSync(key, "tiny");
      expect(String((await start(env))[2])).toMatch(/runner\/key.*at least 8 bytes/);
      writeFileSync(key, "synthetic-key");
      for (const [change, why] of [
        [{ FACTORY_SCANNER: undefined }, /FACTORY_SCANNER is not available/],
        [{ FACTORY_ACCOUNT_FILE: undefined }, /FACTORY_ACCOUNT_FILE/],
      ] as const) {
        const [status, out, said] = await start({ ...env, ...items, ...change });
        expect([status, out]).toStrictEqual([1, ""]);
        expect(String(said)).toMatch(why);
      }
    });
  });

  // Why: one short address would cause every tool call to fail its exact scan, and an unknown one must not stop a start.
  describe("", () => {
    let root: string;
    beforeEach(() => {
      root = realpathSync(mkdtempSync(join(tmpdir(), "factory-accounts-")));
    });
    afterEach(() => {
      if (root !== undefined) rmSync(root, { recursive: true });
    });

    it("the tool server starts without a usable account address", async () => {
      for (const name of ["runner", "postgres"]) mkdirSync(join(root, name), { mode: 0o700 });
      writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
      const file = join(root, "runner/account");
      writeFileSync(join(root, "runner/key"), "synthetic-runner-key", { mode: 0o600 });
      const env = {
        FACTORY_SECRETS_ROOT: root,
        FACTORY_ACCOUNT_FILE: file,
        FACTORY_INSTANCE_ID: "local",
        FACTORY_MCP_PORT: "0",
        PGPORT: "1",
        FACTORY_SCANNER: scanner,
      };
      expect(String((await start(env))[2])).toMatch(/The database .*not ready/);
      writeFileSync(file, "claude: one@example.invalid\ncodex: a@b.co", { mode: 0o600 });
      const [status, out, said] = await start(env);
      expect([status, out]).toStrictEqual([1, ""]);
      expect(String(said)).toMatch(/The database .*not ready/);
      expect(String(said)).not.toMatch(/@/);
    });
  });

  // Why: without its database the service would refuse the owner's every command, and nobody would know why.
  it("the service stops when the database it was given can't be used", async () => {
    expect(await start({ PGHOST: "127.0.0.1", FACTORY_SECRETS_ROOT: "/missing" })).toStrictEqual([
      1,
      "",
      "API stopped. The database credential is not available in FACTORY_SECRETS_ROOT/postgres/factory_app\n",
    ]);
    // With the credential there, the next thing that is missing is named.
    const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-mcp-")));
    testCleanups.push(() => rmSync(root, { recursive: true }));
    mkdirSync(join(root, "postgres"), { mode: 0o700 });
    writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
    const [status, , said] = await start({ PGHOST: "127.0.0.1", FACTORY_SECRETS_ROOT: root });
    expect([status, said]).toStrictEqual([1, "API stopped. The logins in FACTORY_LOGIN_ROOT can't be read\n"]);
  });

  // Why: only this setting may switch the code off. A lost or damaged file must stop the start, never let a yes through, and
  // without a code nobody but programs of this machine may reach the service.
  describe("", () => {
    let root: string;
    beforeEach(() => {
      root = realpathSync(mkdtempSync(join(tmpdir(), "factory-code-")));
    });
    afterEach(() => {
      if (root !== undefined) rmSync(root, { recursive: true });
    });

    it("the service stops unless the approval code is set up, or switched off on this machine's own address", async () => {
      const refused = async (env: NodeJS.ProcessEnv, cause: RegExp) => {
        const [status, out, said] = await start({ FACTORY_SECRETS_ROOT: root, ...env });
        expect([status, out]).toStrictEqual([1, ""]);
        expect(String(said)).toMatch(cause);
      };
      const missing = /approval code is required.*stepup enroll.*approvalCode: false/;
      await refused({ FACTORY_APPROVAL_CODE: "true" }, missing);
      await refused({ FACTORY_APPROVAL_CODE: "true", FACTORY_SECRETS_ROOT: "/missing" }, missing);
      mkdirSync(join(root, "stepup"), { mode: 0o700 });
      writeFileSync(join(root, "stepup/owner"), "damaged", { mode: 0o600 });
      await refused({ FACTORY_APPROVAL_CODE: "true" }, missing);
      for (const value of ["", "off", "False"])
        await refused({ FACTORY_APPROVAL_CODE: value }, /FACTORY_APPROVAL_CODE must be true or false/);
      for (const host of ["0.0.0.0", "::", "192.0.2.1", "::ffff:192.0.2.1", "localhost"])
        await refused(
          { FACTORY_APPROVAL_CODE: "false", FACTORY_API_HOST: host },
          /Without an approval code .* 127\.0\.0\.1/,
        );
      // The mode counts for the project whose file names it, so a bare yes says too little.
      for (const value of ["", "yes", "true"])
        await refused(
          { FACTORY_APPROVAL_CODE: "false", FACTORY_PASSTHROUGH: value },
          /FACTORY_PASSTHROUGH must be false or the ID of the project/,
        );
      // The launcher names the file apart from the API's own secrets. It alone counts then, also while it is missing.
      const apart = { FACTORY_APPROVAL_CODE: "true", FACTORY_SECRETS_ROOT: join(root, "own"), PGHOST: "x" };
      mkdirSync(join(root, "own"), { mode: 0o700 });
      for (const file of [
        join(root, "none/owner"),
        join(root, "stepup/none"),
        join(root, "stepup/owner"),
        "stepup/owner",
      ])
        await refused({ ...apart, FACTORY_STEPUP_FILE: file }, missing);
      // One project may be named, but never while a code is needed, whether the setting says so or is missing.
      const project = "11111111-aaaa-4111-8111-111111111111";
      const set = { version: 1, seedHex: "ab".repeat(32), recoveryHashes: ["cd".repeat(32)] };
      writeFileSync(join(root, "stepup/owner"), JSON.stringify(set), { mode: 0o600 });
      await refused(
        { ...apart, FACTORY_STEPUP_FILE: join(root, "stepup/owner") },
        /The database credential is not available/,
      );
      for (const code of [{ FACTORY_APPROVAL_CODE: "true" }, {}])
        await refused(
          { ...code, FACTORY_PASSTHROUGH: project },
          /Programs can't approve while each approval needs a code/,
        );
      await refused(
        { FACTORY_APPROVAL_CODE: "false", FACTORY_PASSTHROUGH: project, PGHOST: "x" },
        /The database credential is not available/,
      );
      const rootProject = "22222222-bbbb-4222-8222-222222222222";
      const runner = { FACTORY_APPROVAL_CODE: "false", FACTORY_PASSTHROUGH: project, FACTORY_RUNNER_PORT: "0" };
      await refused(runner, /FACTORY_SECRETS_ROOT\/runner\/key is not available/);
      await refused(
        { ...runner, FACTORY_BOOT_ID: rootProject, FACTORY_READINESS_FILE: join(root, "ready") },
        /FACTORY_SECRETS_ROOT\/runner\/key is not available/,
      );
      const among = (projects: string) => ({
        ...{ FACTORY_APPROVAL_CODE: "false", FACTORY_PASSTHROUGH: project, FACTORY_PROJECTS: projects, PGHOST: "x" },
      });
      await refused(among(rootProject), /FACTORY_PASSTHROUGH needs its own project/);
      await refused(among(`${rootProject},${project}`), /The database credential is not available/);
      await refused(
        { ...among(project), FACTORY_CRITICAL_PATHS: "infra/**" },
        /FACTORY_CRITICAL_PATHS must be a JSON list/,
      );
      // Switched off it asks for no such file and goes on to the next thing.
      await refused({ FACTORY_APPROVAL_CODE: "false", PGHOST: "x" }, /The database credential is not available/);
    });
  });

  // Why: a tool server left running behind a failed start would keep its database connections and answer agents.
  describe("", () => {
    let other: ReturnType<typeof createServer>;
    beforeEach(async () => {
      other = createServer().listen(0, "127.0.0.1");
      await once(other, "listening");
    });
    afterEach(async () => {
      await other?.[Symbol.asyncDispose]();
    });

    it("no tool server starts when the API port is taken", async () => {
      const address = other.address();
      if (!(address && typeof address === "object")) expect.unreachable();
      // The broken tool server setting would be named if it had been reached.
      const env = { FACTORY_API_PORT: String(address.port), FACTORY_MCP_PORT: "port" };
      expect(await start(env)).toStrictEqual([1, "", `API stopped. Port ${address.port} is already in use.\n`]);
    });
  });
});
