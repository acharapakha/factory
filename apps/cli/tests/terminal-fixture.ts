import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import "./ends-with-runner.ts";

interface Observed {
  readonly requests: readonly string[];
  readonly costReads: number;
  readonly stepReads: number;
  readonly writes: readonly {
    readonly operationName: string;
    readonly payload: unknown;
    readonly stepUp: unknown;
    readonly expectedRevision?: string;
  }[];
  readonly applied: number;
}

export async function terminalServer(
  t: TestContext,
  scenario = "pending",
  report?: object | null,
  loginRoot?: string,
  timing?: object | "lost" | null,
) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { OperationProblem, startHttp } from "./src/bindings/http.ts";
    import { clientAuth } from "./src/bindings/logins.ts";
    import { chatOf, principal } from "./tests/fixtures/client-sessions.ts";
    import { terminalFixture } from "./tests/fixtures/terminal-service.ts";
    import { answerTiming } from "../cli/tests/timing-answer.ts";
    const scenario = process.env.SCENARIO;
    const talk = scenario.startsWith("talk-");
    const { options, bindings, observed } = terminalFixture(talk ? "agent-at-work" : scenario);
    if (talk) bindings.push(["GetWriterConversation", () => {
      if (scenario === "talk-denied") return undefined;
      if (scenario === "talk-lost") throw new Error("Lost connection");
      throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    }]);
    // Every other server lets this login read the conversation, and nothing is asked in it.
    if (bindings.length && !bindings.some(([name]) => name === "GetWriterConversation"))
      bindings.push(["GetWriterConversation", (_caller, _input, { id }) =>
        ({ itemId: id, pipelineId: "pipe-1", runId: "run-1", revision: "3", reviewedThrough: 0, entries: [] })]);
    if (scenario.startsWith("paused")) {
      let moved = false;
      const status = bindings.find(([name]) => name === "GetWorkStatus");
      const read = status[1];
      status[1] = (...args) => {
        const work = read(...args);
        const items = [{ assignmentId: "task-1", state: "unknown", run: { runId: "run-1", phase: "superseded" } }];
        if (scenario === "paused-with-stop")
          items.push({ assignmentId: "task-2", state: "unknown", run: { runId: "run-2", phase: "stopped" } });
        const tasks = { variant: "known", items, omitted: 0 };
        return { ...work, tasks, status: moved ? "running" : "paused", revision: moved ? "8" : "7" };
      };
      if (scenario === "paused-meanwhile") {
        const resume = bindings.find(([name]) => name === "ResumeWork");
        const write = resume[1];
        resume[1] = (...args) => {
          moved = true;
          const receipt = write(...args);
          if (args[1].expectedRevision === "8") return receipt;
          delete receipt.resultingRef;
          receipt.disposition = "declined";
          receipt.decline = { code: "stale_revision", recovery: { variant: "none" } };
          return receipt;
        };
      }
    }
    let stepReads = 0;
    if (scenario === "received") bindings.push(
      ["ListHumanSteps", () => { stepReads++; return { projectId: "proj-1", items: [] }; }],
      ["GetHumanStepDetails", () => undefined],
    );
    if (scenario === "mark-expired") {
      bindings.find(([name]) => name === "GetApprovalMark")[1] = () => { throw new OperationProblem("unauthenticated"); };
    }
    let costReads = 0;
    if (process.env.REPORT) bindings.push(["GetProjectSpend", () => {
      costReads++;
      return JSON.parse(process.env.REPORT) ?? undefined;
    }]);
    answerTiming(bindings, () => server.closeAllConnections());
    // The router gives out a conversation, and a ticket to a chat, only after a scan.
    const checks = { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } };
    const authenticate = process.env.FACTORY_LOGIN_ROOT ? clientAuth : (token) =>
      token === "synthetic-chat"
        ? { authenticate: async () => ({ ok: true, value: chatOf(principal("alice")) }) }
        : options.clientAuth(token);
    const server = await startHttp({ ...options, clientAuth: authenticate, checks }, bindings);
    const requests = [];
    server.prependListener("request", (request) => requests.push(request.url));
    if (scenario === "disconnect") server.prependListener("request", (request) => {
      if (request.url.includes("item-1")) request.destroy();
    });
    // The test process is gone, however it ended.
    process.on("disconnect", () => process.exit());
    process.on("message", () => process.send({ ...observed(), costReads, stepReads, requests }));
    process.send("http://127.0.0.1:" + server.address().port);
  `,
    ],
    {
      cwd: new URL("../../api/", import.meta.url),
      env: {
        ...compiled,
        SCENARIO: scenario,
        REPORT: JSON.stringify(report),
        TIMING: JSON.stringify(timing),
        FACTORY_LOGIN_ROOT: loginRoot,
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  const output: Buffer[] = [];
  assert.ok(child.stdout && child.stderr);
  child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => output.push(chunk));
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof baseUrl === "string", Buffer.concat(output).toString());
  async function observed(): Promise<Observed> {
    const reply = once(child, "message");
    child.send("observed");
    const [result]: unknown[] = await Promise.race([reply, closed]);
    assert.ok(typeof result === "object" && result !== null);
    return result as Observed;
  }
  return { baseUrl, observed, output: () => Buffer.concat(output).toString() };
}

/** CI keeps the compiled modules of the terminal program for its next start. Its environment holds nothing else. */
const cache = process.env.NODE_COMPILE_CACHE;
export const compiled: Record<string, string> = cache ? { NODE_COMPILE_CACHE: cache } : {};

export async function factoryEnvironment(t: TestContext, baseUrl: string) {
  const state = await mkdtemp(join(tmpdir(), "factory-terminal-"));
  t.after(() => rm(state, { recursive: true, force: true }));
  return { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: state, FACTORY_TOKEN: "synthetic-alice", ...compiled };
}

/** The terminal program and a server in the given scenario. */
export async function setup(
  t: TestContext,
  scenario?: string,
  report?: object | null,
  timing?: object | "lost" | null,
) {
  const server = await terminalServer(t, scenario, report, undefined, timing);
  const env = await factoryEnvironment(t, server.baseUrl);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const run = (args: string[], answers?: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      const tty = answers ? ["--import", "data:text/javascript,process.stdin.isTTY=true"] : [];
      const child = execFile(
        process.execPath,
        [...tty, main, ...args],
        { env, timeout: 5000 },
        (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
      if (answers)
        child.stderr?.on("data", (chunk: string) => {
          if (chunk.includes("Type yes to start this ticket:")) child.stdin?.write(`${answers.shift()}\n`);
        });
    });
  return {
    ...server,
    stateDir: env.FACTORY_STATE_DIR,
    run: (...args: string[]) => run(args),
    terminal: (answer: string, ...args: string[]) => run(args, answer.split("\n")),
  };
}
