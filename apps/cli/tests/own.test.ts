// The commands and the tools for the own layer, against the API's own login, HTTP and binding with a real folder.
import { expect, onTestFinished, test } from "bun:test";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "./ends-with-runner.ts";
import { toolClient } from "./tool-client.ts";

const api = new URL("../../api/", import.meta.url);
const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));

const SERVICE = `
  import { startHttp } from "./src/bindings/http.ts";
  import { clientAuth, logins } from "./src/bindings/logins.ts";
  import { ownBindings } from "./src/bindings/own.ts";
  const owner = await logins.owner();
  const server = await startHttp({
    host: "127.0.0.1", port: 0, clientAuth,
    checks: { protectedValues: [], scanner: { scan: async (bytes) => ({ ok: true, value: bytes.includes("PASTED") ? [{}] : [] }) } },
  }, ownBindings(process.env.FACTORY_OWN_ROOT, async ({ actor }) => actor.actorId === owner.actorId));
  // The test process is gone, however it ended.
  process.on("disconnect", () => process.exit());
  process.send("http://127.0.0.1:" + server.address().port);
`;

async function factory() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-own-")));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const [own, logins] = [join(home, "own"), join(home, "logins")];
  mkdirSync(logins, { mode: 0o700 });
  const login = (args: string[], owner?: string) =>
    execFileSync(process.execPath, ["src/main.ts", "login", "create", ...args], {
      cwd: api,
      env: { FACTORY_LOGIN_ROOT: logins, ...(owner && { FACTORY_TOKEN: owner }) },
      encoding: "utf8",
      timeout: 10_000,
    }).trim();
  const owner = login(["owner"]);
  const child = spawn(process.execPath, ["--input-type=module", "--eval", SERVICE], {
    cwd: api,
    env: { PATH: process.env.PATH, FACTORY_LOGIN_ROOT: logins, FACTORY_OWN_ROOT: own },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  if (!(typeof baseUrl === "string")) expect.unreachable("the service did not start");
  /** The command at the owner's terminal: its exit code and what it says. */
  const terminal = (...args: string[]) =>
    new Promise<{ code: unknown; out: string; err: string }>((resolve) => {
      const env = { FACTORY_API_URL: baseUrl, FACTORY_TOKEN: owner, FACTORY_STATE_DIR: home };
      execFile(process.execPath, [main, "own", ...args], { env, timeout: 20_000 }, (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, out: stdout.trim(), err: stderr.trim() }),
      );
    });
  const tools = async (name: string, credential: string) => {
    const file = join(home, name);
    writeFileSync(file, credential, { mode: 0o600 });
    const client = await toolClient({ FACTORY_API_URL: baseUrl, FACTORY_TOKEN_FILE: file });
    onTestFinished(() => client.close());
    return client.call;
  };
  return { home, own, owner, login, terminal, tools };
}

const commitIn = (text: string) => /[0-9a-f]{40}/.exec(text)?.[0] ?? expect.unreachable(`no commit in: ${text}`);

// Why: the user and their agent have to see and undo the same entries, whoever of the two put them there.
test("the owner lists, adds from a file and undoes at the terminal and through MCP", async () => {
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
  if ((await tool("own_undo", { commit: entries[0].commit.toUpperCase() })).json.changed !== true) expect.unreachable();
  if ((await terminal("list")).out !== EMPTY) expect.unreachable();
});

test("a folder is added with all its files, and what is no text or a link is named", async () => {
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

test("a refusal gives the own layer's sentence, and a key and a wrong login are refused", async () => {
  const { home, owner, login, terminal, tools } = await factory();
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
  const chat = await tools("chat-login", login(["chats", "--chats"], owner));
  if ((await chat("own_list")).json.code !== "access_denied") expect.unreachable();
  if ((await chat("own_add", input)).json.code !== "access_denied") expect.unreachable();
  if ((await terminal("list")).out !== "Nothing of your own yet.") expect.unreachable();
  if ((await terminal("add", "instruction", file)).code !== 2) expect.unreachable();
});
