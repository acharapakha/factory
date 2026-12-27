import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

interface Observed {
  readonly costReads: number;
  readonly writes: readonly {
    readonly operationName: string;
    readonly payload: unknown;
    readonly stepUp: unknown;
    readonly expectedRevision?: string;
  }[];
  readonly applied: number;
}

export async function terminalServer(t: TestContext, scenario = "pending", report?: object | null) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { startHttp } from "./src/bindings/http.ts";
    import { terminalFixture } from "./tests/fixtures/terminal-service.ts";
    const { options, bindings, observed } = terminalFixture(process.env.SCENARIO);
    let costReads = 0;
    if (process.env.REPORT) bindings.push(["GetProjectSpend", () => {
      costReads++;
      return JSON.parse(process.env.REPORT) ?? undefined;
    }]);
    const server = await startHttp(options, bindings);
    if (process.env.SCENARIO === "disconnect") server.prependListener("request", (request) => {
      if (request.url.includes("item-1")) request.destroy();
    });
    process.on("message", () => process.send({ ...observed(), costReads }));
    process.send("http://127.0.0.1:" + server.address().port);
  `,
    ],
    {
      cwd: new URL("../../api/", import.meta.url),
      env: { SCENARIO: scenario, REPORT: JSON.stringify(report) },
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

export async function factoryEnvironment(t: TestContext, baseUrl: string) {
  const state = await mkdtemp(join(tmpdir(), "factory-terminal-"));
  t.after(() => rm(state, { recursive: true, force: true }));
  return { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: state, FACTORY_TOKEN: "synthetic-alice" };
}
