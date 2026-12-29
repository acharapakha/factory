import { afterEach, describe, expect, it, spyOn } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { closeFixtures } from "../apps/api/tests/fixtures/folder.ts";
import { service } from "../apps/api/tests/fixtures/http.ts";
import { admissionVerb } from "../apps/cli/src/admission.ts";
import { createCommands } from "../apps/cli/src/commands.ts";
import { ask } from "../deploy/local/command.ts";
import { addresses, factoryCommand } from "../deploy/local/factory.ts";
import { startTickets } from "../deploy/local/setup.ts";
import { cleanHomes, PROJECT, recoveryHome, repository } from "../deploy/local/test/home.ts";
import { startCommand } from "../deploy/local/test/start-command.ts";
import { startMachine } from "../deploy/local/test/start-machine.ts";
import { withStartLock } from "./factory-up-lock.ts";

async function checkAutomaticAdmission(fixture: ReturnType<typeof recoveryHome>, note: string) {
  let mode: "manual" | "auto" = "manual";
  standInFor({
    bun: ({ args, env }) => {
      expect(args).toEqual([
        join(repository, "apps/cli/src/main.ts"),
        "--project",
        PROJECT,
        "admission",
        "auto",
        "--max-open",
        "1",
      ]);
      expect(env.FACTORY_HOME).toBe(fixture.at.home);
      mode = "auto";
      return {};
    },
  });
  expect(
    await startTickets(fixture.at, fixture.env, repository, (_file, args, env) => ask("bun", args, env)),
  ).toBeUndefined();
  expect(existsSync(note)).toBe(false);
  const send = service({}, []);
  const versions = await send("/versions");
  expect(versions.status).toBe(200);
  const versionBody: unknown = await versions.json();
  const fetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        switch (path) {
          case "/versions":
            return Response.json(versionBody);
          case "/v1/capabilities":
            return Response.json({ versions: versionBody, authorizedChoices: [PROJECT], operations: [] });
          case `/v1/projects/${PROJECT}/capabilities`:
            return Response.json({
              versions: versionBody,
              projectId: PROJECT,
              name: "one",
              operations: ["GetAdmission"],
              channels: [],
            });
          case `/v1/projects/${PROJECT}/admission`:
            return Response.json({
              projectId: PROJECT,
              mode,
              maxOpen: 1,
              revision: 1,
              activeItemIds: [],
              draining: false,
            });
          default:
            return expect.unreachable(path);
        }
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  try {
    const commands = createCommands(() => ({
      baseUrl: "http://127.0.0.1:8080",
      token: "synthetic",
      stateDir: fixture.at.home,
    }));
    const status = await admissionVerb(commands).run({
      args: [],
      options: {},
      project: PROJECT,
      terminal: false,
      ask: async () => expect.unreachable(),
      requireHiddenInput: () => expect.unreachable(),
      askHidden: async () => expect.unreachable(),
      show() {},
    });
    expect(status).toMatchObject({ status: "ok", text: expect.stringContaining("Mode: auto. Open items: 0 of 1") });
  } finally {
    fetch.mockRestore();
  }
}

async function boardCommand(fixture: ReturnType<typeof recoveryHome>, code: string) {
  const path = join(fixture.root, "board", "main.js");
  standInFor({
    "board-code": ({ args, env }) => {
      expect(args).toEqual([path, "code"]);
      expect(env.FACTORY_TOKEN).toBeUndefined();
      expect(env.FACTORY_BOARD_PORT).toBe(String(addresses(fixture.env).board));
      return { stdout: code };
    },
  });
  const lines: string[] = [];
  const status = await factoryCommand(["board"], fixture.env, {
    boardContractFile: fixture.boardContractFile,
    processes: { startOf: async () => "today", commandStart: async () => "today", exists: () => true },
    run: (_file, args, env) => ask("board-code", args, env),
    output: { log: (line) => lines.push(line), error: (line) => lines.push(line) },
  });
  expect(status, lines.join("\n")).toBe(0);
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe("factory up", () => {
  afterEach(async () => {
    try {
      await closeFixtures();
    } finally {
      await cleanHomes();
    }
  });
  it("an empty home is told everything it lacks, and once it has it the factory starts, stops and starts again", async () =>
    withStartLock(async () => {
      const fixture = recoveryHome(undefined, standInFor);
      const { at, env, projectFile } = fixture;
      delete env.FACTORY_LINEAR_PLUGIN;
      delete env.FACTORY_CODEX_PROGRAM;
      const project = join(at.home, "project.yaml");
      const account = join(at.runner, "account");
      rmSync(project);
      const refused = async (...expected: RegExp[]) => {
        const result = existsSync(project)
          ? await fixture.run("up")
          : await startCommand(["up"], env, startMachine().system);
        expect(result.status, result.stderr).toBe(1);
        const [first, ...missing] = result.stderr.trimEnd().split("\n  - ");
        expect(first).toBe("The factory can't start yet:");
        expect(missing).toHaveLength(expected.length);
        for (const pattern of expected)
          expect(
            missing.some((line) => pattern.test(line)),
            result.stderr,
          ).toBe(true);
      };
      await refused(/There is no project file/);
      const secretAccount = "claude: hidden-account@example.org\n";
      writeFileSync(account, secretAccount, { mode: 0o644 });
      writeFileSync(project, readFileSync(join(repository, "deploy/local/project.example.yaml")), { mode: 0o600 });
      await refused(/chmod 600/, /angle brackets/);
      chmodSync(account, 0o600);
      projectFile(1);
      await refused(/No Claude plugin brings Linear/);
      const plugin = join(env.HOME ?? expect.unreachable(), ".claude/plugins/synced/one/tracker");
      mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
      writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tracker"}');
      writeFileSync(
        join(plugin, ".mcp.json"),
        '{"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp"}}}',
      );

      const port = addresses(fixture.env).board;
      fixture.put("mounted", "");
      fixture.onProgram("runner", ({ FACTORY_HOST_ID }) => ({
        line: `Runner ready for ${PROJECT} on host ${FACTORY_HOST_ID}\nAPI confirmed program checks for ${PROJECT}: ready`,
      }));
      fixture.onProgram("board", (env) => {
        expect(env.FACTORY_BOARD_PORT).toBe(String(port));
        expect(env.FACTORY_API_URL).toBe(`http://127.0.0.1:${addresses(fixture.env).api}`);
        expect(env.FACTORY_TOKEN).toBeTruthy();
        fixture.put(`board-code:${env.FACTORY_BOARD_ROOT}`, String(port));
        return undefined;
      });
      const note = join(fixture.at.home, ".starts-tickets");
      copyFileSync(join(fixture.at.home, "project.yaml"), note);
      const start = await fixture.start("up", async () => {
        const second = await fixture.run("up");
        expect(second.status).toBe(1);
        expect(second.stderr).toMatch(/Another start of the factory runs/);
        const board = await boardCommand(fixture, `Stand-in code for port ${port}`);
        expect(board).toBe(`Stand-in code for port ${port}`);
        expect(fixture.get("mounted")).toBe("db");
        await checkAutomaticAdmission(fixture, note);
      });
      expect(start.stdout.trimEnd().split("\n").at(-1)).toBe("The factory is stopped.");
      expect(start.calls).toMatch(/stack-up[\s\S]*stack-down/);
      expect(fixture.get("mounted")).toBe("");
      expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");

      fixture.put("mounted", "db");
      fixture.put("partial", fixture.healthy);
      fixture.env.FACTORY_BOARD_APP = join(fixture.root, "no-board");
      const restarted = await fixture.start("up");
      expect(restarted.text).toMatch(/cannot check the board/);
      expect(restarted.calls).not.toMatch(/stack-(up|down)/);
      expect(fixture.get("mounted")).toBe("db");
      expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");
      const output = start.text + restarted.text;
      expect(output).not.toContain(secretAccount.trim());
      for (const name of readdirSync(join(fixture.at.secrets, "postgres"))) {
        const secret = readFileSync(join(fixture.at.secrets, "postgres", name), "utf8").trim();
        expect(output).not.toContain(secret);
      }
    }));

  it("an empty home can start with an independently installed board and request its code", async () =>
    withStartLock(async () => {
      const fixture = recoveryHome(undefined, standInFor);
      const live = await fixture.start("up", async () => {
        expect(await boardCommand(fixture, "DEMO-1234")).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      });
      expect(live.stdout).toContain(`Board: http://factory.localhost:${addresses(fixture.env).board}`);
    }));
});
