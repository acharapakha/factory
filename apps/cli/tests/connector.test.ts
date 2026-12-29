// The connector guide and the check as an agent calls them through MCP: with a home folder of its own, and no
// login or factory.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { toolClient } from "./tool-client.ts";

const EXAMPLE = join(import.meta.dirname, "../../../packages/ports/guide/work-source");
const home = mkdtempSync(join(tmpdir(), "connector-home-"));
const own = join(home, ".factory/own/connectors");
let agent: Awaited<ReturnType<typeof toolClient>>;

before(async () => {
  agent = await toolClient({ HOME: home });
});
after(async () => {
  await agent.close();
  rmSync(home, { recursive: true, force: true });
});

async function whole(name: string, input: Record<string, unknown>) {
  let text = "";
  let answer = await agent.call(name, input);
  for (;;) {
    text += answer.json.untrustedText;
    if (answer.json.next === undefined) return { ...answer, text };
    answer = await agent.call(name, { ...input, from: answer.json.next });
  }
}

function connector(id: string) {
  const folder = join(own, id);
  cpSync(EXAMPLE, folder, { recursive: true });
  const file = join(folder, "index.ts");
  writeFileSync(file, readFileSync(file, "utf8").replace('id: "connector-example"', `id: ${JSON.stringify(id)}`));
  writeFileSync(join(folder, "connector.yaml"), `id: ${id}\nkind: work-source\n`);
  return folder;
}

test("the guide comes in pages with the skill, the types and the example", async () => {
  const first = await agent.call("connector_guide", { kind: "work-source" });
  assert.ok(first.json.next > 0);
  const { text } = await whole("connector_guide", { kind: "work-source" });
  assert.equal(text.length, first.json.length);
  assert.match(text, /name: build-connector/);
  assert.match(text, /export interface WorkSource \{/);
  assert.ok(text.includes(readFileSync(join(EXAMPLE, "conformance.ts"), "utf8")));

  const runtime = await whole("connector_guide", { kind: "worker-runtime" });
  assert.match(runtime.text, /name: build-connector[\s\S]*export interface WorkerRuntime/);
  assert.doesNotMatch(runtime.text, /ConformanceRuntime/);
});

test("a check that passes says so", async () => {
  connector("connector-example");
  const { isError, json } = await agent.call("connector_check", { id: "connector-example" });
  assert.equal(isError, false, JSON.stringify(json));
  assert.deepEqual(json, { passed: true, message: "All cases passed: connector-example (work-source)." });
});

test("a failed check gives the failed cases with their messages", async () => {
  const file = join(connector("connector-faulty"), "index.ts");
  writeFileSync(file, readFileSync(file, "utf8").replace("polling: true,", "polling: false,"));
  const { isError, json, text } = await whole("connector_check", { id: "connector-faulty" });
  assert.equal(isError, true);
  assert.equal(json.code, "check_failed");
  assert.match(text, /✖ capabilities and health .*\n.*connector must support webhooks or polling/);
});

test("every page of a long report comes from one run, and endless output is cut", async () => {
  const file = join(connector("connector-noisy"), "index.ts");
  const original = readFileSync(file, "utf8");
  // The pauses let the pipe drain, or the end of the process drops most of it.
  const noise = `for (let i = 0; i < 40; i += 1) {
  console.log("noise ".repeat(10_000));
  await new Promise((resolve) => setTimeout(resolve, 10));
}
throw new Error("broken at the end");
`;
  writeFileSync(file, `${original}\n${noise}`);
  const first = await agent.call("connector_check", { id: "connector-noisy" });
  assert.equal(first.json.code, "check_failed");
  assert.ok(first.json.length <= 1_000_000, String(first.json.length));

  // The connector is mended between two pages: the report stays the one that was begun.
  writeFileSync(file, original);
  const next = { id: "connector-noisy", from: first.json.next };
  const rest = await whole("connector_check", next);
  assert.equal(rest.json.length, first.json.length);
  assert.match(rest.text, /broken at the end/);

  // A new run replaces it, and a passed one leaves no pages.
  assert.equal((await agent.call("connector_check", { id: "connector-noisy" })).json.passed, true);
  assert.equal((await agent.call("connector_check", next)).json.code, "no_report");
});

test("connector checks look under FACTORY_HOME", async (t) => {
  const trial = join(home, "trial");
  const client = await toolClient({ HOME: home, FACTORY_HOME: trial });
  t.after(() => client.close());
  const { json } = await client.call("connector_check", { id: "absent" });
  assert.equal(json.message, `There is no folder ${join(trial, "own/connectors/absent")}.`);
});

test("what can't be checked is one sentence", async () => {
  const said = async (id: string) => (await agent.call("connector_check", { id })).json.message;
  assert.equal(await said("absent"), `There is no folder ${join(own, "absent")}.`);
  mkdirSync(join(own, "bare"));
  const file = join(own, "bare/connector.yaml");
  const known = "the known kinds are: work-source, worker-runtime.";
  assert.equal(await said("bare"), `${file} needs a line \`kind: <kind>\`; ${known}`);
  writeFileSync(join(own, "bare/connector.yaml"), "kind: code-host\n");
  assert.equal(await said("bare"), `${file} names an unknown kind; ${known}`);
});
