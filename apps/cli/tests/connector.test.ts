// The connector guide and the check as an agent calls them through MCP: with a home folder of its own, and no
// login or factory.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toolClient } from "./tool-client.ts";

const EXAMPLE = join(import.meta.dirname, "../../../packages/ports/guide/work-source");
const HOST_EXAMPLE = join(EXAMPLE, "../code-host");
const home = mkdtempSync(join(tmpdir(), "connector-home-"));
const own = join(home, ".factory/own/connectors");
let agent: Awaited<ReturnType<typeof toolClient>>;

const runSuite: NonNullable<Parameters<typeof toolClient>[1]> = async (kind, folder, collect) => {
  if (kind === "worker-runtime") {
    collect("Not checked: models, signed out, quota.\n");
    return { late: false, passed: true };
  }
  if (kind === "code-host") {
    expect(folder).toBe(join(own, "code-host"));
    collect("Declared code host gaps: branchProtection, hostChecks, mergeQueue, repoVisibility.\n");
    return { late: false, passed: true };
  }
  expect(kind).toBe("work-source");
  const source = readFileSync(join(folder, "index.ts"), "utf8");
  if (source.includes('throw new Error("broken at the end")')) {
    for (let i = 0; i < 40; i++) collect(`${"noise ".repeat(10_000)}\n`);
    collect("broken at the end\n");
    return { late: false, passed: false };
  }
  if (source.includes("missingIssueFacts: (ids)")) {
    collect(
      "✖ failing tests:\n✖ automatic start failed (0.1ms)\n  No ticket from this tracker can start by itself without instanceId and getIssueFacts.\n",
    );
    return { late: false, passed: false };
  }
  if (!folder.endsWith("/connector-complete")) {
    collect("Not checked: earlier case.\nDeclared tracker gaps: revisionAuthor.\n");
    collect("Not checked: an unknown kind of status.\n");
    collect("Declared tracker gaps: audience, queueLabelNames, revisionAuthor, teamVisibility, workflowStates.\n");
  }
  return { late: false, passed: true };
};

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

describe("connector", () => {
  beforeAll(async () => {
    agent = await toolClient({ HOME: home }, runSuite);
  });

  afterAll(async () => {
    await agent.close();
    rmSync(home, { recursive: true, force: true });
  });

  it("the guide comes in pages with the skill, the types and the example", async () => {
    const first = await agent.call("connector_guide", { kind: "work-source" });
    expect(first.json.next > 0).toBeTruthy();
    const { text } = await whole("connector_guide", { kind: "work-source" });
    expect(text.length).toBe(first.json.length);
    expect(text).toMatch(/name: build-connector/);
    expect(text).toMatch(/export interface WorkSource \{/);
    expect(text.includes(readFileSync(join(EXAMPLE, "conformance.ts"), "utf8"))).toBeTruthy();

    const runtime = await whole("connector_guide", { kind: "worker-runtime" });
    expect(runtime.text).toMatch(/name: build-connector[\s\S]*export interface WorkerRuntime/);
    expect(runtime.text).toContain(readFileSync(join(EXAMPLE, "../../src/conformance/worker-runtime.ts"), "utf8"));
    expect(runtime.text).toContain("export function providerConformance");
    expect(runtime.text).toContain("export interface ConformanceProvider");
  });

  // Why: an agent needs the port, stand-in hook signatures, check judgement and example to build a code host.
  it("serves the code-host skill, port and example through MCP", async () => {
    const { text } = await whole("connector_guide", { kind: "code-host" });
    expect(text).toContain("name: build-connector");
    expect(text).toContain("export interface CodeHostConnector");
    expect(text).toContain(readFileSync(join(EXAMPLE, "../../src/conformance/code-host-stand-in.ts"), "utf8"));
    expect(text).toContain(readFileSync(join(EXAMPLE, "../../src/code-host/checks.ts"), "utf8"));
    for (const file of ["connector.yaml", "index.ts", "conformance.ts"]) {
      expect(text).toContain(readFileSync(join(HOST_EXAMPLE, file), "utf8"));
    }
  });

  // Why: the passing check shows the four code-host gaps in plain words on the result line.
  it("reports code-host gaps through MCP", async () => {
    cpSync(HOST_EXAMPLE, join(own, "code-host"), { recursive: true });
    const { isError, json } = await agent.call("connector_check", { id: "code-host" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json.message).toBe(
      "All cases passed: code-host (code-host). Declared code host gaps: which branches are protected, checks from the host, a merge queue, who can see the repository.",
    );
  });

  it("the worker-runtime guide gives the absolute RuntimeFault import path on its first page", async () => {
    const { json } = await agent.call("connector_guide", { kind: "worker-runtime" });
    const modulePath = join(EXAMPLE, "../../src/worker-runtime/index.ts");
    expect(json.untrustedText).toContain(`import { RuntimeFault } from ${JSON.stringify(modulePath)};`);
  });

  // Why: a passing tracker check reports both declared gaps and unchecked status kinds.
  it("a check that passes says so", async () => {
    connector("connector-example");
    const { isError, json } = await agent.call("connector_check", { id: "connector-example" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json).toStrictEqual({
      passed: true,
      message:
        "Checked cases passed: connector-example (work-source). Declared tracker gaps: who takes part, labels, who wrote a change, who can see a project, other kinds of status than its own. Not checked: an unknown kind of status.",
    });
  });

  it("a fully checked tracker adds no gaps or unchecked cases to the result", async () => {
    connector("connector-complete");
    const { isError, json } = await agent.call("connector_check", { id: "connector-complete" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json).toStrictEqual({
      passed: true,
      message: "All cases passed: connector-complete (work-source).",
    });
  });

  // Why: a successful local check must still tell the user which provider cases it leaves unchecked.
  it("a worker-runtime check reports unchecked provider cases", async () => {
    const folder = connector("local-agent");
    writeFileSync(join(folder, "connector.yaml"), "kind: worker-runtime\n");
    const { isError, json } = await agent.call("connector_check", { id: "local-agent" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json).toStrictEqual({
      passed: true,
      message: "Checked cases passed: local-agent (worker-runtime). Not checked: models, signed out, quota.",
    });
  });

  // Why: the report shows the case that failed and explains why its batch read is required.
  it("a failed check gives the failed cases with their messages", async () => {
    const file = join(connector("connector-faulty"), "index.ts");
    writeFileSync(file, readFileSync(file, "utf8").replace("getIssueFacts: (ids)", "missingIssueFacts: (ids)"));
    const { isError, json, text } = await whole("connector_check", { id: "connector-faulty" });
    expect(isError).toBe(true);
    expect(json.code).toBe("check_failed");
    expect(text).toMatch(
      /✖ automatic start .*\n.*No ticket from this tracker can start by itself without instanceId and getIssueFacts\./,
    );
  });

  it("every page of a long report comes from one run, and endless output is cut", async () => {
    const file = join(connector("connector-noisy"), "index.ts");
    const original = readFileSync(file, "utf8");
    const noise = `for (let i = 0; i < 40; i += 1) {
  console.log("noise ".repeat(10_000));
}
throw new Error("broken at the end");
`;
    writeFileSync(file, `${original}\n${noise}`);
    const first = await agent.call("connector_check", { id: "connector-noisy" });
    expect(first.json.code).toBe("check_failed");
    expect(first.json.length <= 1_000_000, String(first.json.length)).toBeTruthy();

    // The connector is mended between two pages: the report stays the one that was begun.
    writeFileSync(file, original);
    const next = { id: "connector-noisy", from: first.json.next };
    const rest = await whole("connector_check", next);
    expect(rest.json.length).toBe(first.json.length);
    expect(rest.text).toMatch(/broken at the end/);

    // A new run replaces it, and a passed one leaves no pages.
    expect((await agent.call("connector_check", { id: "connector-noisy" })).json.passed).toBe(true);
    expect((await agent.call("connector_check", next)).json.code).toBe("no_report");
  });

  describe("with a custom FACTORY_HOME", () => {
    const trial = join(home, "trial");
    let client: Awaited<ReturnType<typeof toolClient>>;
    beforeEach(async () => {
      client = await toolClient({ HOME: home, FACTORY_HOME: trial }, runSuite);
    });
    afterEach(async () => {
      await client?.close();
    });
    it("connector checks look under FACTORY_HOME", async () => {
      const { json } = await client.call("connector_check", { id: "absent" });
      expect(json.message).toBe(`There is no folder ${join(trial, "own/connectors/absent")}.`);
    });
  });

  it("what can't be checked is one sentence", async () => {
    const said = async (id: string) => (await agent.call("connector_check", { id })).json.message;
    expect(await said("absent")).toBe(`There is no folder ${join(own, "absent")}.`);
    mkdirSync(join(own, "bare"));
    const file = join(own, "bare/connector.yaml");
    const known = "the known kinds are: work-source, worker-runtime, code-host.";
    expect(await said("bare")).toBe(`${file} needs a line \`kind: <kind>\`; ${known}`);
    writeFileSync(join(own, "bare/connector.yaml"), "kind: calendar\n");
    expect(await said("bare")).toBe(`${file} names an unknown kind; ${known}`);
  });
});
