import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { test } from "node:test";
import { boardReads } from "../src/reads.ts";

// Why: a slow factory would get slower with every open tab, if each of them started a question of its own.
test("all tabs share one question for as long as the factory takes", async (t) => {
  const asked: ServerResponse[] = [];
  const factory = createServer((_, response) => {
    asked.push(response);
    factory.emit("asked");
  }).listen(0, "127.0.0.1");
  t.after(() => factory.close());
  await once(factory, "listening");
  const address = factory.address();
  assert.ok(address && typeof address === "object");
  const read = boardReads({ baseUrl: `http://127.0.0.1:${address.port}`, token: "x", projectId: "proj-1" }, -1);
  const answers = [read(), read()];
  await once(factory, "asked");
  answers.push(read());
  asked[0]?.writeHead(500).end();
  for (const answer of answers) await assert.rejects(answer, { problem: "no_answer" });
  assert.equal(asked.length, 1);
  const next = read();
  await once(factory, "asked");
  asked[1]?.writeHead(500).end();
  await assert.rejects(next);
});
