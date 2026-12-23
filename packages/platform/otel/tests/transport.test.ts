import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { log, metric, withSpan } from "../src/index.ts";
import { PROJECT, start } from "./support/telemetry.ts";

async function listener(t: TestContext) {
  const paths: (string | undefined)[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url);
    request.resume();
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, paths };
}

// Why: the SDK follows HTTP_PROXY, for this machine's own collector too. Telemetry then went to somebody else's program.
test("every signal reaches the collector directly, whatever proxy the environment names", async (t) => {
  const [collector, proxy] = [await listener(t), await listener(t)];
  // An exception for this machine would hide a proxy that is used. This file is a process of its own.
  for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY"]) {
    delete process.env[name];
    delete process.env[name.toLowerCase()];
  }
  process.env.HTTP_PROXY = proxy.url;
  const to = (signal: string) => ({ mode: "otlp_http", url: `${collector.url}/v1/${signal}` }) as const;
  const telemetry = start({ traces: to("traces"), logs: to("logs"), metrics: to("metrics") });
  await withSpan("container.op", { projectId: PROJECT }, async () =>
    log("info", "session.turn_failed", { projectId: PROJECT }),
  );
  metric("factory.journal.depth", 1, { projectId: PROJECT });
  await telemetry.shutdown();
  assert.deepEqual(proxy.paths, []);
  assert.deepEqual(collector.paths.sort(), ["/v1/logs", "/v1/metrics", "/v1/traces"]);
});
