import { expect, onTestFinished, test } from "bun:test";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalJson } from "@acharapakha/factory-contracts/sdk";
import { toolClient } from "./tool-client.ts";

const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const fixture = new URL("../../../packages/contracts/fixtures/valid/work/WorkResult/brief.json", import.meta.url);
const { value: example } = JSON.parse(await readFile(fixture, "utf8"));

/** A chat's tools against a server that stores a result for the example's item. */
async function chat(stored: unknown, { operations, path } = { operations: ["GetResult"], path: "result" }) {
  const project = `/v1/projects/${example.projectId}`;
  const server = createServer((request, response) => {
    const answers: Record<string, unknown> = {
      "/versions": versions,
      "/v1/capabilities": { versions, authorizedChoices: [example.projectId], operations: [] },
      [`${project}/capabilities`]: {
        projectId: example.projectId,
        versions,
        name: "fixture",
        operations,
        channels: [],
      },
      [`${project}/items/${example.itemId}/${path}`]: stored,
    };
    const answer = answers[request.url ?? ""];
    response.writeHead(answer ? 200 : 500, { "content-type": "application/json" }).end(JSON.stringify(answer));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  const state = await mkdtemp(join(tmpdir(), "factory-tool-result-"));
  const file = join(state, "login");
  await writeFile(file, "synthetic-chat\n", { mode: 0o600 });
  const client = await toolClient({
    FACTORY_API_URL: `http://127.0.0.1:${address.port}`,
    FACTORY_STATE_DIR: state,
    FACTORY_TOKEN_FILE: file,
  });
  onTestFinished(async () => {
    await client.close();
    server.close();
    server.closeAllConnections();
    await rm(state, { recursive: true, force: true });
  });
  return (input: Record<string, unknown> = {}) => client.call("result", { item: example.itemId, ...input });
}

// Why: a chat without a shell turns a report into the next tickets, so it must be able to read it.
test("a chat reads the brief that the research of an item found", async () => {
  const { isError, json } = await (await chat(example))();
  if (isError !== false) expect.unreachable();
  expect(json.itemId).toBe(example.itemId);
  if (json.next !== undefined) expect.unreachable();
  const { summary, questions, directions } = JSON.parse(json.untrustedText).brief.body;
  expect({ summary, questions, directions }).toStrictEqual({
    summary: "Two readers.",
    questions: ["Which one runs first?"],
    directions: ["Trace reads.", "Check the logs."],
  });
});

// Why: a report that is cut would lose findings without anybody noticing. The contract limits a brief to less than a
// page, and only the research read gives reports.
test("a long result comes in two pages that together are the whole text", async () => {
  const { body, ...bound } = example.result.brief;
  const report = {
    ...bound,
    kind: "report",
    body: {
      findings: "0123456789".repeat(1_600),
      references: [{ path: "README.md", line: 1 }],
      unverified: "Nothing.",
      recommendations: "abcdefghij".repeat(400),
      followUps: "None.",
    },
  };
  const resultDigest = `sha256:${createHash("sha256").update(canonicalJson(report)).digest("hex")}`;
  const result = { variant: "report", report, resultDigest, labels: example.result.labels };
  const read = await chat(
    { ...example, result },
    {
      operations: ["GetResult", "GetResearchResult"],
      path: "research",
    },
  );
  const { json: first } = await read();
  if (first.next !== 16_000) expect.unreachable();
  const { json: second } = await read({ from: first.next });
  if (second.next !== undefined) expect.unreachable();
  const whole = first.untrustedText + second.untrustedText;
  expect(whole.length).toBe(first.length);
  expect(JSON.parse(whole)).toStrictEqual(result);
});

test("a result that does not match its digest is refused without its text", async () => {
  const result = { ...example.result, resultDigest: `sha256:${"0".repeat(64)}` };
  const { isError, json } = await (await chat({ ...example, result }))();
  if (isError !== true) expect.unreachable();
  if (json.code !== "result_unavailable") expect.unreachable();
  expect(JSON.stringify(json)).not.toMatch(/Two readers|Which one runs first|Trace reads|Check the logs/);
});

test("an item without a stored result is no error", async () => {
  const { isError, json } = await (await chat({ ...example, result: { variant: "none" } }))();
  if (isError !== false) expect.unreachable();
  if (json.untrustedText !== '{"variant":"none"}') expect.unreachable();
});
