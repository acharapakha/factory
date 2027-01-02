import { expect, spyOn } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import * as docker from "../packages/connectors/container-docker/src/index.ts";
import { err, ok } from "../packages/contracts/kernel/src/index.ts";
import { validateDigest } from "../packages/contracts/src/index.ts";
import { gitCommand, runGit, workspaceCommand } from "../packages/features/session/tests/git.ts";
import * as scan from "../packages/platform/scan/src/index.ts";
import type { ContainerRuntime } from "../packages/ports/src/container-runtime/index.ts";

const cleanups: (() => void)[] = [];

export function closeSessionHostStandIns() {
  const cleanup = new DisposableStack();
  for (const close of cleanups.splice(0)) cleanup.defer(close);
  cleanup.dispose();
}

export function memoryHttp() {
  const servers = new Map<number, http.Server>();
  let port = 31000;
  const listen = spyOn(http.Server.prototype, "listen").mockImplementation(function (
    this: http.Server,
    ...args: unknown[]
  ) {
    const localPort = ++port;
    servers.set(localPort, this);
    this.address = () => ({ port: localPort, address: "127.0.0.1", family: "IPv4" });
    this.close = (callback?: (error?: Error) => void) => {
      servers.delete(localPort);
      callback?.();
      return this;
    };
    this.closeAllConnections = () => {};
    const callback = args.at(-1);
    if (typeof callback === "function") callback();
    return this;
  });
  cleanups.push(() => listen.mockRestore());
  const inMemory = async (...[input, init]: Parameters<typeof globalThis.fetch>) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const localPort = Number(url.port);
    const server = servers.get(localPort);
    if (!server) throw new Error("Connection refused");
    const headers = { ...Object.fromEntries(request.headers), host: url.host };
    const incoming = Object.assign(Readable.from([Buffer.from(await request.arrayBuffer())]), {
      headers,
      headersDistinct: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value]])),
      method: request.method,
      url: url.pathname + url.search,
      socket: { localPort },
      complete: true,
    });
    const answer = Promise.withResolvers<Response>();
    let status = 200;
    let body = "";
    const response = {
      setHeader() {},
      on() {},
      writeHead(code: number) {
        status = code;
      },
      write(chunk: string) {
        body += chunk;
      },
      end(chunk = "") {
        answer.resolve(new Response(status === 204 ? null : body + chunk, { status }));
      },
      destroy() {
        answer.reject(new Error("Response destroyed"));
      },
    };
    server.emit("request", incoming, response);
    return answer.promise;
  };
  const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(inMemory, { preconnect: () => {} }));
  cleanups.push(() => fetch.mockRestore());
}

export function gitPrograms() {
  standInFor({
    setfacl: () => ({}),
    git: ({ args, cwd, env, input }: Call) => {
      const command = [...args];
      while (command[0] === "-c") command.splice(0, 2);
      if (command[0] === "-C") [, cwd] = command.splice(0, 2);
      cwd ??= env.GIT_DIR;
      if (!cwd) throw new Error("Git stand-in needs a folder");
      const [verb, ...rest] = command;
      if (verb === "ls-remote" || verb === "grep") return { status: 1 - Number(verb === "ls-remote") };
      if (verb === "tag") return {};
      if (verb === "rev-parse" && rest[0] === "base") return { stdout: "f".repeat(40) };
      if (verb === "fetch" && rest.at(-1) === "f".repeat(40)) return { status: 1 };
      if (verb === "ls-files") return {};
      if (env.GIT_DIR && verb === "pack-objects") {
        let answer = { status: 1, stdout: "" };
        runGit({ args: [...args], cwd, env, input: Buffer.from(input), maxBuffer: 1024 * 1024 }, (error, stdout) => {
          answer = { status: error ? 1 : 0, stdout: stdout.toString() };
        });
        return answer;
      }
      const blob = rest[1];
      if (verb === "cat-file" && rest[0] === "blob" && blob?.startsWith("HEAD:")) {
        const path = blob.slice(5);
        const bytes = readFileSync(join(cwd, path), "utf8");
        return { stdout: bytes.replaceAll("\r\n", "\n") };
      }
      if (verb === "ls-tree" && rest.includes("--name-only")) {
        return {
          stdout: rest
            .slice(rest.indexOf("--") + 1)
            .filter((path) => path === "pkg/package.json")
            .join("\0"),
        };
      }
      try {
        const result = gitCommand(cwd, command, Buffer.from(input));
        if (verb === "diff" && rest.includes("--name-only") && rest.at(-1) === "pkg")
          return {
            stdout: result
              .toString()
              .split("\0")
              .filter((path) => path.startsWith("pkg/"))
              .join("\0"),
          };
        return { stdout: result.toString() };
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === 1)
          return { status: 1, stdout: "output" in error ? String(error.output) : "" };
        throw error;
      }
    },
  });
}

type Spec = Parameters<ContainerRuntime["createSandbox"]>[0];
type Net = Parameters<ContainerRuntime["createNetwork"]>[0];
export const exited = { exitCode: 0, oomKillSeen: false, error: null };

export async function* bytes(output = "") {
  if (output) yield Buffer.from(output);
}
export function execAnswer(stdout = "", exitCode = 0) {
  return ok({
    id: "exec",
    stdout: bytes(stdout),
    stderr: bytes(),
    wait: async () => ok({ exitCode, oomKilledDuringExec: false }),
    cancel: async () => ok({ terminated: true as const, method: "container_stop" as const }),
  });
}

/** A Git command of the host in a checkout, or undefined for any other command. */
export function gitAnswer(workspace: string, argv: readonly string[]) {
  const at = argv.indexOf("git");
  if (at >= 0) {
    let subcommand = at + 1;
    while (argv[subcommand] === "-c") subcommand += 2;
    if (argv[subcommand] === "ls-tree" && argv.includes("--")) {
      const revision = argv[subcommand + 1] ?? expect.unreachable();
      const path = argv.at(-1) ?? expect.unreachable();
      const entries = gitCommand(workspace, ["ls-tree", "-r", revision]).toString().split("\n");
      return execAnswer(
        entries
          .filter((line) => line.endsWith(`\t${path}`))
          .map((line) => `${line}\n`)
          .join(""),
      );
    }
    try {
      return execAnswer(gitCommand(workspace, argv.slice(at + 1)).toString());
    } catch {
      return execAnswer("", 1);
    }
  }
  return undefined;
}

export function engine(
  data: string,
  imageId: string,
  base: ReturnType<
    typeof import("../packages/features/session/tests/host-fixture.ts").fixtureHost
  >["options"]["containers"],
) {
  const boxes = new Map<string, Spec>();
  const networks = new Map<string, Net>();
  const made: string[] = [];
  let serial = 0;
  const folder = ({ projectId, runId }: Pick<Spec["scope"], "projectId" | "runId">) =>
    join(data, "projects", projectId, "runs", runId);
  if (!validateDigest(imageId)) expect.unreachable();
  const unused = () => expect.unreachable("Unexpected container operation");
  const runtime: ContainerRuntime = {
    ...base,
    capabilities: unused,
    health: unused,
    createResource: unused,
    inspect: unused,
    logs: unused,
    reapOrphans: unused,
    inspectImage: async (ref) => ok({ id: imageId, repoDigests: [ref], os: "linux", architecture: "arm64" }),
    reconcileNetwork: async (operationId, scope) => {
      const match = [...networks].find(
        ([, spec]) => spec.operationId === operationId && spec.scope.kind === scope.kind,
      );
      return ok(match ? { ...match[1], id: match[0], name: match[0] } : null);
    },
    reconcileContainer: async (operationId, scope) => {
      const match = [...boxes].find(([, spec]) => spec.operationId === operationId && spec.scope.kind === scope.kind);
      return ok(match ? { id: match[0], name: match[0], scope: match[1].scope, imageId } : null);
    },
    createNetwork: async (spec) => {
      const id = `network-${++serial}`;
      networks.set(id, spec);
      made.push("network");
      return ok({ ...spec, id, name: id });
    },
    inspectNetwork: async (id) =>
      ok({
        id,
        name: id,
        internal: true,
        isolatedGateway: true,
        endpoints: [{ containerId: "proxy", ipv4: "172.19.0.2" }],
        labels: {},
      }),
    createSandbox: async (spec) => {
      const id = `box-${++serial}`;
      boxes.set(id, spec);
      made.push(spec.operationId);
      return ok({ id, name: id, scope: spec.scope, imageId });
    },
    start: async (id) => {
      const spec = boxes.get(id) ?? expect.unreachable(id);
      if (spec.operationId === "empty-folders") {
        for (const name of ["workspace", "home", "skills"])
          rmSync(join(folder(spec.scope), name), { force: true, recursive: true });
      }
      return ok(undefined);
    },
    remove: async (id) => (boxes.delete(id) ? ok(undefined) : err({ kind: "unavailable", reason: "missing sandbox" })),
    removeNetwork: async (id) =>
      networks.delete(id) ? ok(undefined) : err({ kind: "unavailable", reason: "missing network" }),
    listManaged: async () =>
      ok({
        containers: [...boxes].map(([id, { scope, operationId }]) => ({
          id,
          name: id,
          kind: "sandbox" as const,
          projectId: scope.projectId,
          operationId,
          createdAtMs: 0,
          labels: { "factory.run_id": scope.runId, "factory.assignment_id": scope.assignmentId },
        })),
        networks: [...networks].map(([id, { scope, operationId }]) => ({
          id,
          name: id,
          kind: "sandbox-network" as const,
          projectId: scope.projectId,
          operationId,
          createdAtMs: 0,
          labels: { "factory.run_id": scope.kind === "sandbox-network" ? scope.runId : "" },
        })),
      }),
    exec: async (id, _scope, { argv, stdin }) => {
      const spec = boxes.get(id) ?? expect.unreachable(id);
      const workspace = join(folder(spec.scope), "workspace");
      const git = gitAnswer(workspace, argv);
      if (git) return git;
      if (argv[0] === "bash" && (argv.includes("pipefail") || stdin instanceof Uint8Array)) {
        const answer = workspaceCommand(
          workspace,
          argv[0],
          [...argv.slice(1)],
          stdin instanceof Uint8Array ? stdin : undefined,
        );
        return execAnswer(answer.stdout.toString(), answer.status);
      }
      if (argv[0] === "sh" && argv[2]?.startsWith("git config --local")) return execAnswer();
      // These commands finish before the activity monitor's first interval.
      if (argv[0] === "node" && argv[1] === "-e" && stdin === undefined && argv[2]?.includes("/proc"))
        return execAnswer("0 0\n", 137);
      if (argv[0] === "bash" && argv.length === 3) return execAnswer();
      throw new Error(`Unexpected sandbox command: ${argv.join(" ")}`);
    },
  };
  return { runtime, boxes, networks, made, folder };
}

export function put(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export function reproductionPrograms() {
  const scanner = spyOn(scan, "openScanner").mockResolvedValue(
    ok({
      scan: async (bytes) =>
        ok(
          Buffer.from(bytes).includes(`ya29.${"a".repeat(24)}`)
            ? [{ kind: "rule", rule: "oauth", startLine: 1, startColumn: 1, endLine: 1, endColumn: 30 }]
            : [],
        ),
      extractSecret: async () => expect.unreachable(),
    }),
  );
  cleanups.push(() => scanner.mockRestore());
}

export async function nodeReport(text: string, file: string, workspace: string) {
  const name = text.match(/test\("([^"]+)"/)?.[1]?.replace('protected-" + "value', "protected-value") ?? "sum";
  const shownName = text.includes('"protected-" + "value"')
    ? "protected-value"
    : text.includes('"ya29." +')
      ? `ya29.${"a".repeat(24)}`
      : name;
  const total = (() => {
    try {
      return readFileSync(join(workspace, "total.mjs"), "utf8");
    } catch {
      return "";
    }
  })();
  const helper = text.includes("./helper.mjs")
    ? readFileSync(join(workspace, file.includes("/pkg/") ? "pkg/tests/helper.mjs" : "tests/helper.mjs"), "utf8")
    : "";
  const fixed = total.includes("a[1]");
  const passed = fixed || helper.includes("= 1") || text.includes("total([1]), 1");
  const lines = text.split(/\r?\n/);
  const position = lines.findIndex((line) => line.includes("t.assert.strictEqual"));
  const body = lines[position] ?? "";
  const column =
    (text.includes("if (total") && !fixed ? body.lastIndexOf("strictEqual") : body.indexOf("strictEqual")) + 1;
  const assertion = {
    file: `file://${text.includes("check(t)") ? "/workspace/tests/helper.mjs" : file}`,
    line: text.includes("998") ? 1000 : position + 1,
    column: text.includes("vm.runInThisContext") ? 1 : column,
    passed,
  };
  const details = {
    type: "test",
    error: { failureType: "testCodeFailure", cause: { code: "ERR_ASSERTION", operator: "strictEqual" } },
  };
  const end = { type: passed ? "test:pass" : "test:fail", data: { file, name: shownName, details } };
  async function* events() {
    yield end;
    if (text.includes("console.log")) yield { type: "test:stdout", data: {} };
    if (text.split('test("includes the last entry"').length > 2) yield end;
    if (position >= 0) yield { type: "test:diagnostic", data: { file, message: JSON.stringify(assertion) } };
    yield { type: "test:summary", data: { file, success: passed, counts: { tests: 1 } } };
    yield { type: "test:summary", data: { success: passed, counts: { tests: 1 } } };
  }
  let code = passed ? 0 : 1;
  const output = await Array.fromAsync(
    docker.reproductionReporter(events(), (exit) => {
      code = exit;
    }),
  );
  return execAnswer(output.join(""), code);
}

export async function askWorkspace(url: string, token: string, name: string, args: object): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  return response.json();
}
