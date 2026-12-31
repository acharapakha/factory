import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { workspaceClone } from "../packages/connectors/workspace-clone/src/index.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import type { ChangeSummary } from "../packages/contracts/src/index.ts";
import { git } from "../packages/features/session/tests/git.ts";
import { closeHostFixtures, execution, fixtureHost } from "../packages/features/session/tests/host-fixture.ts";
import {
  askWorkspace,
  closeSessionHostStandIns,
  engine,
  execAnswer,
  gitPrograms,
  memoryHttp,
  put,
} from "./session-host-stand-ins.ts";

const CHECK = "pnpm run check:changed";
const write = "mkdir tests && echo 1 > value && git add . && git commit -qm checked && echo left > value2";

describe("session host", () => {
  beforeEach(() => memoryHttp());
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      closeSessionHostStandIns();
    }
  });
  for (const [name, checked, restart] of [
    ["fake Claude calls the workspace server", false, false],
    ["Docker keeps the checked commit", true, false],
    ["Docker holds nothing after a restarted worker cleaned up", true, "after"],
    ["Docker holds nothing after a crash that left only the agent's private folders", true, "alone"],
    ["Docker prepares the run again after a kill before the token", true, "before"],
  ] as const) {
    it(name, async () => {
      gitPrograms();
      const f = fixtureHost();
      const data = join(f.root, "data");
      mkdirSync(data, { mode: 0o700 });
      const e = engine(data, f.launch.sandboxImageDigest, f.options.containers);
      f.options.containers = e.runtime;
      f.options.workspace = workspaceClone({ dataRoot: data });
      mkdirSync(f.workspace);
      git(f.workspace, "init");
      if (checked && !restart) {
        put(
          join(f.workspace, "package.json"),
          JSON.stringify({ scripts: { "check:changed": "pnpm run test:changed" } }),
        );
      }
      f.launch.workspace = { repository: "sample", baseRevision: git(f.workspace, "commit", "-m", "initial") };
      const folder = e.folder(f.receipt);
      const workspace = join(folder, "workspace");
      const content = {
        objective: "Implement the ticket.",
        messages: [],
      };
      f.options.readTurn = async (input) => ({ execution: input, content });
      let mirror: string | undefined;
      let checks: ChangeSummary["checks"];
      f.options.stage = async (_id, summary, _diff, path) => {
        checks = summary.checks;
        mirror = path;
      };
      const exec = e.runtime.exec;
      e.runtime.exec = async (id, scope, request) => {
        if (request.argv.at(-1) === write) {
          put(join(workspace, "value"), "1");
          put(join(workspace, "tests/new.test.cjs"), "requires value");
          git(workspace, "commit", "-m", "checked");
          put(join(workspace, "value2"), "left");
          return execAnswer();
        }
        if (request.argv[3] === "check") {
          if (request.argv[4] === "node") return execAnswer();
          if (request.argv.slice(6).join(" ") === CHECK) {
            expect(request.argv.slice(4, 6)).toStrictEqual(["env", `BASE=${f.launch.workspace?.baseRevision}`]);
            return execAnswer("", existsSync(join(workspace, "value")) ? 0 : 1);
          }
        }
        return exec(id, scope, request);
      };
      f.state.turn = async function* () {
        const spec = f.specs.at(-1) ?? expect.unreachable();
        const url = spec.workspaceToolsUrl ?? expect.unreachable();
        const token = f.state.token ?? expect.unreachable();
        expect(await askWorkspace(url, token, "run", { command: write })).toMatchObject({ result: { isError: false } });
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "assistant.text", text: "checked" };
        yield { type: "turn.completed", stopReason: "end" };
      };
      const nothingLeft = () => expect([e.boxes.size, e.networks.size]).toStrictEqual([0, 0]);
      const a = await f.open();
      if (restart === "before") {
        const create = e.runtime.createSandbox;
        const killed = Promise.withResolvers<void>();
        e.runtime.createSandbox = async (spec) => {
          expect((await create(spec)).ok).toBeTrue();
          killed.resolve();
          return new Promise(() => {});
        };
        void a.calls["session.provision.v1"](f.receipt);
        await killed.promise;
        e.runtime.createSandbox = create;
        const b = await f.open();
        nothingLeft();
        await b.ready();
        expect([e.boxes.size, e.networks.size]).toStrictEqual([1, 1]);
        expect((await b.end()).disposition).toBe("removed");
        nothingLeft();
        expect(f.errors).toStrictEqual([]);
        return;
      }
      await a.ready();
      if (restart) {
        expect(readdirSync(workspace)).toContain(".git");
        if (restart === "alone") {
          put(join(workspace, "x/y/z"), "");
          put(join(folder, "home", f.receipt.assignmentId, "x/y/z"), "");
          e.boxes.clear();
          e.networks.clear();
        }
        e.made.length = 0;
        await f.open(false);
        expect(e.made).toStrictEqual(restart === "alone" ? ["network", "empty-folders"] : ["empty-folders"]);
        expect(existsSync(folder)).toBeFalse();
        nothingLeft();
        expect(f.errors).toStrictEqual([]);
        await expect(a.end()).rejects.toMatchObject({ type: "cleanup_failed" });
        return;
      }
      try {
        const result = await a.run({ ...execution, turnContentDigest: digest(content) });
        if (result.variant !== "completed") expect.unreachable();
        if (checked) {
          if (!(mirror && result.wipCommit)) expect.unreachable();
          expect(git(mirror, "cat-file", "-t", result.wipCommit)).toBe("commit");
          expect<unknown>(checks).toStrictEqual([
            { command: CHECK, end: { variant: "exited", exitCode: 0 }, place: "sandbox" },
          ]);
        }
      } finally {
        await a.end();
      }
      nothingLeft();
      expect(f.errors).toStrictEqual([]);
    });
  }
});
