import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import { Server as HttpServer } from "node:http";
import { Server } from "node:net";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  type AgyHost,
  type AgyValues,
  agyRuntime,
  outcomeOf,
  programReader,
  readQuota,
  runCheck,
} from "@acharapakha/factory-connectors/runtime-agy";
import type { AssignmentId, AttemptId, ProjectId, RunId } from "@acharapakha/factory-contracts";
import { openCheckServer, parseFields } from "@acharapakha/factory-platform/host-program/check";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { runRecordedProgram } from "./agy-programs.ts";
import { install, PROFILE, settings, TOOLS } from "./fake.ts";

/** Dispatch to the real check server handlers without binding sockets. */
function memoryTransport() {
  const servers = new Map<number, Server>();
  let nextPort = 8000;
  const listen = function (this: Server, _port: number, _host: string, ready: () => void) {
    const port = nextPort++;
    this.address = () => ({ address: "127.0.0.1", family: "IPv4", port });
    servers.set(port, this);
    ready();
    return this;
  } as typeof Server.prototype.listen;
  const close = function (this: Server, done?: () => void) {
    const address = this.address();
    if (address && typeof address !== "string") servers.delete(address.port);
    done?.();
    return this;
  };
  const sockets = [
    spyOn(Server.prototype, "listen").mockImplementation(listen),
    spyOn(HttpServer.prototype, "listen").mockImplementation(listen as typeof HttpServer.prototype.listen),
    spyOn(Server.prototype, "close").mockImplementation(close),
    spyOn(HttpServer.prototype, "close").mockImplementation(close as typeof HttpServer.prototype.close),
  ];
  const network = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        const server = servers.get(Number(url.port));
        if (!server) throw new Error(`Unexpected request to ${url.host}`);
        if (!(server instanceof HttpServer)) {
          const socket = Object.assign(new EventEmitter(), { destroy() {} });
          server.emit("connection", socket);
          return new Response(null);
        }
        const body = Buffer.from(await request.arrayBuffer());
        const message = Object.assign(Readable.from(body.length ? [body] : []), {
          method: request.method,
          url: url.pathname + url.search,
          headers: Object.fromEntries(request.headers),
        });
        const response = Promise.withResolvers<Response>();
        let status = 200;
        let headers: HeadersInit = {};
        server.emit("request", message, {
          writeHead(code: number, fields: HeadersInit) {
            status = code;
            headers = fields;
          },
          end(text?: string) {
            response.resolve(new Response(text || null, { status, headers }));
          },
          destroy() {
            response.reject(new Error("Check server failed"));
          },
        });
        return response.promise;
      },
      { preconnect: fetch.preconnect },
    ),
  );
  return () => {
    network.mockRestore();
    for (const socket of sockets.reverse()) socket.mockRestore();
  };
}

const name = "the installed program passes the check, works, stops and refuses a wrong token";
describe("agy", () => {
  let restoreTransport: ReturnType<typeof memoryTransport>;
  let fake: ReturnType<typeof install>;
  const servers: (() => void | Promise<void>)[] = [];
  beforeEach(() => {
    restoreTransport = memoryTransport();
    fake = install();
  });
  afterEach(async () => {
    try {
      for (const close of servers.splice(0).reverse()) await close();
    } finally {
      try {
        fake?.dispose();
      } finally {
        restoreTransport();
      }
    }
  });

  for (const configured of [false, true]) {
    it(configured ? `${name}: configured AGY_PROGRAM` : name, async () => {
      const program = configured ? join(fake.root, "custom-agy") : fake.launcher;
      if (configured) await copyFile(fake.launcher, program);
      const readProgram = programReader(program, settings, 20_000, fake.host);

      const installed = await readProgram();
      fake.set({
        usage: {
          status: "SUCCESS",
          command: {
            name: "usage",
            data: {
              groups: [
                {
                  name: "Gemini Models",
                  buckets: [
                    { window: "5h", remaining_fraction: 0.25 },
                    { window: "weekly", remaining_fraction: 0.5 },
                  ],
                },
              ],
            },
          },
        },
      });
      const quota = await readQuota("account-1", installed, fake.home, 30_000, undefined, fake.host);
      if (quota.variant !== "observed") expect.unreachable();
      expect(quota.windows.map(({ kind, remaining }) => [kind, remaining])).toStrictEqual([
        ["5h", 25],
        ["7d", 50],
      ]);

      const checks = join(fake.root, "checks");
      const evidence = await runCheck(
        {
          program: installed,
          profile: PROFILE,
          tools: TOOLS,
          folder: checks,
          signal: new AbortController().signal,
        },
        fake.host,
      );
      expect(outcomeOf(evidence, TOOLS), JSON.stringify(evidence.routeResults)).toBe("isolated");
      expect(readdirSync(checks)).toStrictEqual([]);
      const now = await readProgram();
      expect([now.version, now.digest]).toStrictEqual([installed.version, installed.digest]);

      const server = await openCheckServer({
        tools: TOOLS,
        tool: {
          description: "Takes a note.",
          inputSchema: { type: "object", properties: { note: { type: "string" } } },
        },
        asksModel: () => false,
        model: () => {},
      });
      servers.push(server.close);
      let token = "";
      let workedTurn = true;
      const runDir = join(fake.root, "runs", "one");
      const recording = await readFile(join(import.meta.dirname, "recordings", "called.jsonl"), "utf8");
      standInFor({
        [installed.path]: async ({ args, cwd, input }) => {
          expect(args).toContain("--agent");
          if (!cwd) expect.unreachable("Missing program working directory");
          const { message } = parseFields(input);
          expect(message).toMatchObject({ content: expect.stringContaining("with the note heron") });
          const config = await readFile(join(cwd, ".agents", "mcp_config.json"), "utf8");
          const { mcpServers } = parseFields(config);
          expect(mcpServers).toMatchObject({
            sandbox: { serverUrl: server.urls.sandbox, headers: { Authorization: `Bearer ${server.token}` } },
          });
          const endpoint = mcpServers as { sandbox: { serverUrl: string; headers: Record<string, string> } };
          const { serverUrl, headers } = endpoint.sandbox;
          const reply = await fetch(serverUrl, {
            method: "POST",
            headers,
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "read_file", arguments: { note: "heron" } },
            }),
          });
          expect(reply.ok).toBe(true);
          return { stdout: recording };
        },
      });
      const launch: AgyHost["launch"] = async (command) => {
        if (!workedTurn) return fake.host.launch(command);
        if (command.input === null) expect.unreachable("Missing turn input");
        const completed = runRecordedProgram(command, command.input);
        return {
          output: (async function* () {
            yield Buffer.from((await completed).stdout);
          })(),
          send: () => expect.unreachable("Unexpected additional turn input"),
          complaint: async () => "",
          ended: completed.then(() => 0),
          stop: async () => {
            await completed;
          },
        };
      };
      const runtime = agyRuntime(
        { program, profile: PROFILE, tools: TOOLS, runToken: async () => token },
        { ...fake.host, launch },
      );
      const run = async (text: string, given: string, stopAtStart = false) => {
        token = given;
        const events: RuntimeEvent<AgyValues>[] = [];
        const handle = await runtime.start({
          project: "project-1" as ProjectId,
          assignment: "assignment-1" as AssignmentId,
          fence: { runId: "run-1" as RunId, attemptId: "attempt-1" as AttemptId, generation: 1 },
          assembly: "assembly-1",
          workspace: { kind: "clone", path: "/workspace" },
          runDir,
          prompt: "Do exactly what the objective says. Be brief.",
          gatewayUrl: server.urls.factory,
          workspaceToolsUrl: server.urls.sandbox,
          profile: PROFILE,
          ceiling: "ceiling-1",
        });
        let stopping: Promise<void> | undefined;
        const objective = { ref: "objective-1", text };
        for await (const event of handle.turn({
          sequence: 1,
          batch: "b",
          objective,
          messages: [],
          possiblySeen: false,
        })) {
          events.push(event);
          if (stopAtStart && event.type === "session.started") stopping = handle.interrupt("stop");
        }
        await stopping;
        expect(existsSync(runDir)).toBe(false);
        return events;
      };

      const worked = await run(
        "Call read_file once with the note heron. Then answer with the word done.",
        server.token,
      );
      expect(worked.at(-1), worked.map(({ type }) => type).join()).toStrictEqual({
        type: "turn.completed",
        stopReason: "end",
      });
      expect(server.seen().toolCalls).toStrictEqual([{ note: "heron" }]);
      expect(worked.find(({ type }) => type === "usage")).toBeDefined();

      workedTurn = false;
      fake.set({ scenario: "hold" });
      const stopped = await run("Count slowly from 1 to 500, one number per line.", server.token, true);
      expect(stopped.at(-1)).toStrictEqual({ type: "error", errorClass: "transient", detail: "interrupted_stop" });

      const wrong = await run("Call read_file once with the note crow.", "wrong-token-0123456789abcdef".repeat(2));
      expect(wrong).toStrictEqual([{ type: "error", errorClass: "transient", detail: "tool_server_unavailable" }]);
      expect(fake.turns().length).toBe(1);
      expect(server.seen().toolCalls).toStrictEqual([{ note: "heron" }]);
    });
  }
});
