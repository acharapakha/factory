import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { api, cli, closeCliFixtures, registerCliCleanup, type Wire } from "./cli-fixture.ts";
import { toolClient } from "./tool-client.ts";

type Client = ReturnType<typeof createClient>;
type Add = Parameters<Client["addOwn"]>[0];
type Undo = Parameters<Client["undoOwn"]>[0];
type List = Extract<Awaited<ReturnType<Client["listOwn"]>>["answer"], { variant: "listed" }>;
type Entry = Wire<List["entries"][number]>;
const owner = "synthetic-owner";
const projectId = "proj-1";
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const badRole =
  'Own instruction "everyone" must be one of all, lead, validator, researcher, implement, review, investigate.';

async function factory() {
  const home = mkdtempSync(join(tmpdir(), "factory-own-"));
  registerCliCleanup(() => rmSync(home, { recursive: true, force: true }));
  const own = join(home, "own");
  mkdirSync(join(home, "logins"));
  const entries = new Map<string, { entry: Entry; files: Add["files"] }>();
  let changes = 0;
  const nextCommit = () => (++changes).toString(16).padStart(40, "a");
  const baseUrl = api(async (request, response) => {
    const send = (body: object, status = 200, contentType = "application/json") =>
      response.writeHead(status, { "content-type": contentType }).end(JSON.stringify(body));
    const problem = (code: string, status: number) =>
      send(
        { type: `urn:factory:problem:${code}`, title: code, code, status, retryable: false, correlationId: "corr-1" },
        status,
        "application/problem+json",
      );
    if (request.url === "/versions") return send(versions);
    if (request.url === "/v1/capabilities") return send({ versions, authorizedChoices: [projectId], operations: [] });
    const ownerLogin = request.headers.authorization === `Bearer ${owner}`;
    if (request.url === `/v1/projects/${projectId}/capabilities`)
      return send({
        versions,
        projectId,
        name: "Factory",
        channels: [],
        operations: ownerLogin ? ["SubmitApprovalDecision"] : [],
      });
    if (!ownerLogin) return problem("access_denied", 404);
    if (request.url === "/v1/instance/own" && request.method === "GET") {
      const rows = [...entries.values()].map(({ entry }) => entry).sort((a, b) => b.kind.localeCompare(a.kind));
      return send({ answer: { variant: "listed", entries: rows } });
    }
    const input = JSON.parse(Buffer.concat(await request.toArray()).toString());
    if (request.url === "/v1/instance/own" && request.method === "POST") {
      const { requestId, kind, name, files, why }: Add = input;
      if (files.some(({ content }) => content.includes("PASTED"))) return problem("quarantined", 403);
      if (kind === "instruction" && name === "everyone")
        return send({ requestId, answer: { variant: "refused", reason: badRole } }, 202);
      const path = join(own, `${kind}s`, kind === "instruction" ? `${name}.md` : name);
      if (JSON.stringify(entries.get(path)?.files) === JSON.stringify(files))
        return send({ requestId, answer: { variant: "unchanged" } }, 202);
      const commit = nextCommit();
      for (const file of files) {
        const target = kind === "instruction" ? path : join(path, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, file.content);
      }
      entries.set(path, {
        entry: {
          kind,
          name,
          why,
          commit,
          state: kind === "connector" ? "waiting" : "on",
          time: "1970-01-01T00:16:40.000Z",
        },
        files,
      });
      return send({ requestId, answer: { variant: "changed", commit } }, 202);
    }
    if (request.url === "/v1/instance/own/undo" && request.method === "POST") {
      const { requestId, commit }: Undo = input;
      const previous = [...entries].find(([, { entry }]) => entry.commit === commit.toLowerCase());
      if (!previous)
        return send(
          { requestId, answer: { variant: "refused", reason: "That commit is not in the own history." } },
          202,
        );
      rmSync(previous[0], { recursive: true });
      entries.delete(previous[0]);
      return send({ requestId, answer: { variant: "changed", commit: nextCommit() } }, 202);
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  });
  const terminal = async (...args: string[]) => {
    const env = { FACTORY_API_URL: baseUrl, FACTORY_TOKEN: owner, FACTORY_STATE_DIR: home };
    const { status, stdout, stderr } = await cli(env, ["own", ...args]);
    return { code: status, out: stdout.trim(), err: stderr.trim() };
  };
  const tools = async (name: string, credential: string) => {
    const file = join(home, name);
    writeFileSync(file, credential, { mode: 0o600 });
    const client = await toolClient({ FACTORY_API_URL: baseUrl, FACTORY_TOKEN_FILE: file });
    registerCliCleanup(() => client.close());
    return client.call;
  };
  return { home, own, owner, terminal, tools };
}

const commitIn = (text: string) => /[0-9a-f]{40}/.exec(text)?.[0] ?? expect.unreachable(`no commit in: ${text}`);

describe("own", () => {
  afterEach(closeCliFixtures);

  // Why: the user and their agent have to see and undo the same entries, whoever of the two put them there.
  it("the owner lists, adds from a file and undoes at the terminal and through MCP", async () => {
    const { home, own, owner, terminal, tools } = await factory();
    const tool = await tools("owner-login", owner);
    const EMPTY = "Nothing of your own yet.";
    expect(await terminal("list")).toStrictEqual({ code: 0, out: EMPTY, err: "" });
    expect((await tool("own_list")).json).toStrictEqual({ entries: [], message: EMPTY });

    const file = join(home, "lead.md");
    writeFileSync(file, "Write short sentences.\n");
    const added = await terminal("add", "instruction", file, "--why", "Shorter texts");
    expect(added.code, added.err).toBe(0);
    expect(readFileSync(join(own, "instructions/lead.md"), "utf8")).toBe("Write short sentences.\n");
    expect((await terminal("add", "instruction", file, "--why", "Again")).out).toMatch(/Nothing was changed/);

    const files = [
      { path: "connector.yaml", content: "kind: work-source\n" },
      { path: "bin/run.sh", content: "#!/bin/sh\n" },
    ];
    const made = await tool("own_add", { kind: "connector", name: "my-tracker", files, why: "--Our tracker" });
    expect(made.isError, JSON.stringify(made.json)).toBe(false);
    expect(readFileSync(join(own, "connectors/my-tracker/bin/run.sh"), "utf8")).toBe("#!/bin/sh\n");

    const { entries } = (await tool("own_list")).json;
    expect(entries.map(({ time: _, ...entry }: { time: string }) => entry)).toStrictEqual([
      { kind: "instruction", name: "lead", state: "on", commit: commitIn(added.out), why: "Shorter texts" },
      { kind: "connector", name: "my-tracker", state: "waiting", commit: made.json.commit, why: "--Our tracker" },
    ]);
    const lines = (await terminal("list")).out.split("\n");
    expect(lines[0]).toBe(`instruction  lead  on  ${entries[0].time}  ${entries[0].commit}  "Shorter texts"`);
    expect(lines[1] ?? "").toMatch(/^connector {2}my-tracker {2}waiting {2}/);

    if ((await terminal("undo", made.json.commit)).code !== 0) expect.unreachable();
    if ((await tool("own_undo", { commit: entries[0].commit.toUpperCase() })).json.changed !== true)
      expect.unreachable();
    if ((await terminal("list")).out !== EMPTY) expect.unreachable();
  });

  it("a folder is added with all its files, and what is no text or a link is named", async () => {
    const { home, own, terminal } = await factory();
    const folder = join(home, "greeting");
    mkdirSync(join(folder, "scripts"), { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), "Say hello.\n");
    writeFileSync(join(folder, "scripts/hello.sh"), "echo hello\n");
    const add = () => terminal("add", "skill", `${folder}/`, "--why", "Greet people");
    if ((await add()).code !== 0) expect.unreachable();
    expect(readFileSync(join(own, "skills/greeting/scripts/hello.sh"), "utf8")).toBe("echo hello\n");

    writeFileSync(join(folder, "logo"), Buffer.from([0xff, 0xfe]));
    expect((await add()).err).toMatch(/logo isn't UTF-8 text\./);
    rmSync(join(folder, "logo"));
    symlinkSync(join(home, "logins"), join(folder, "scripts/link"));
    expect((await add()).err).toMatch(/scripts\/link is a link or no regular file\./);
  });

  it("a refusal gives the own layer's sentence, and a key and a wrong login are refused", async () => {
    const { home, owner, terminal, tools } = await factory();
    const file = join(home, "everyone.md");
    writeFileSync(file, "Be kind.\n");
    const sentence =
      'Own instruction "everyone" must be one of all, lead, validator, researcher, implement, review, investigate.';
    const refused = await terminal("add", "instruction", file, "--why", "Kindness");
    expect(refused).toStrictEqual({ code: 1, out: "", err: `factory: refused: own_refused. ${sentence}` });
    const tool = await tools("owner-login", owner);
    const input = {
      kind: "instruction",
      name: "everyone",
      files: [{ path: "everyone.md", content: "x" }],
      why: "Kindness",
    };
    const said = await tool("own_add", input);
    expect([said.isError, said.json.message]).toStrictEqual([true, sentence]);
    expect((await terminal("undo", "abcd")).err).toMatch(/That commit is not in the own history\.$/);

    const pasted = await tool("own_add", { ...input, name: "all", files: [{ path: "all.md", content: "PASTED" }] });
    if (pasted.json.code !== "quarantined") expect.unreachable();

    // The owner's login opens these three tools and no other, and a chat's login opens none of the three.
    if ((await tool("projects")).isError !== true) expect.unreachable();
    const chat = await tools("chat-login", "synthetic-chat");
    if ((await chat("own_list")).json.code !== "access_denied") expect.unreachable();
    if ((await chat("own_add", input)).json.code !== "access_denied") expect.unreachable();
    if ((await terminal("list")).out !== "Nothing of your own yet.") expect.unreachable();
    if ((await terminal("add", "instruction", file)).code !== 2) expect.unreachable();
  });
});
