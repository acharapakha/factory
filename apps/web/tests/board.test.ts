import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, chromium, type Page } from "playwright-core";

const MAIN = join(import.meta.dirname, "../src/main.ts");
const LOGIN = "synthetic-alice";

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise((done) => server.close(done));
  return typeof address === "object" && address ? address.port : 0;
}

async function firstLine(child: ChildProcess, starts: string): Promise<string> {
  assert.ok(child.stdout);
  const said: string[] = [];
  for await (const line of createInterface({ input: child.stdout })) {
    if (line.startsWith(starts)) return line;
    said.push(line);
  }
  return assert.fail(`It ended without "${starts}": ${said.join("\n")}`);
}

/** The board with its own server, and a stand-in for the factory's API whose answers a test can change. */
async function setup(t: TestContext) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "board-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const lives = (child: ChildProcess) => {
    const closed = once(child, "close");
    t.after(async () => {
      child.kill("SIGKILL");
      await closed;
    });
    return child;
  };
  const code = `
    import { startHttp } from "./src/bindings/http.ts";
    import { boardFixture } from "./tests/fixtures/board-service.ts";
    const { options, bindings } = boardFixture();
    const server = await startHttp(options, bindings);
    console.log("API " + server.address().port);
  `;
  const api = lives(
    spawn(process.execPath, ["--input-type=module", "--eval", code], {
      cwd: join(import.meta.dirname, "../../api"),
      stdio: ["ignore", "pipe", "inherit", "ipc"],
    }),
  );
  const apiPort = (await firstLine(api, "API ")).slice(4);
  const port = await freePort();
  const env = {
    PATH: process.env.PATH,
    FACTORY_API_URL: `http://127.0.0.1:${apiPort}`,
    FACTORY_TOKEN: LOGIN,
    FACTORY_PROJECT: "proj-1",
    FACTORY_BOARD_PORT: String(port),
    FACTORY_BOARD_ROOT: join(folder, "board"),
  };
  const start = async () => {
    const child = lives(spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "inherit"] }));
    await firstLine(child, "Board ready: ");
    return child;
  };
  return {
    port,
    address: `http://factory.localhost:${port}`,
    folder: env.FACTORY_BOARD_ROOT,
    start,
    newCode: () =>
      /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(execFileSync(process.execPath, [MAIN, "code"], { env, encoding: "utf8" }))?.[0] ??
      "",
    async answers(scenario: string) {
      const changed = once(api, "message");
      api.send(scenario);
      await changed;
    },
  };
}

interface Reply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}
/** A request with exactly these headers, as any program can send one. */
function send(port: number, method: string, path: string, headers: Record<string, string>, body?: string) {
  const { promise, resolve, reject } = Promise.withResolvers<Reply>();
  const asked = request({ host: "127.0.0.1", port, method, path, headers }, async (response) => {
    const parts: Buffer[] = [];
    for await (const part of response) parts.push(part);
    resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(parts).toString() });
  });
  asked.on("error", reject);
  asked.end(body);
  return promise;
}

// Why: any site the owner visits, and any program on the machine, can send requests to this port. None may read the
// project, and no answer may give the factory's login away.
test("only the page itself, opened with a one-time code, gets the project's data", { timeout: 60_000 }, async (t) => {
  const board = await setup(t);
  const { port, address, folder, newCode } = board;
  const first = await board.start();
  const own = { Host: `factory.localhost:${port}`, "Sec-Fetch-Site": "same-origin" };
  const login = { ...own, Origin: address, "Content-Type": "application/json" };
  const enter = (code: string, headers: Record<string, string> = login) =>
    send(port, "POST", "/login", headers, JSON.stringify({ code }));
  const read = (headers: Record<string, string>) => send(port, "GET", "/data/board", headers);

  assert.equal((await read(own)).status, 401);
  const code = newCode();
  assert.equal((await enter(code, { ...login, Origin: "http://factory.localhost:1" })).status, 403);
  assert.equal((await enter(code, { ...login, "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await enter(code, { ...login, "Content-Type": "text/plain" })).status, 403);
  assert.equal((await enter("AAAA-AAAA")).status, 403);
  const entered = await enter(code.toLowerCase());
  assert.equal(entered.status, 200);
  const [set] = entered.headers["set-cookie"] ?? [];
  assert.match(set ?? "", /; HttpOnly; SameSite=Strict; /);
  const Cookie = set?.split(";")[0] ?? "";
  assert.equal((await enter(code)).status, 403, "a code works once");

  const good = await read({ ...own, Cookie });
  assert.equal(good.status, 200);
  assert.equal(JSON.parse(good.body).items.length, 12);
  const refused = [
    [421, await read({ ...own, Cookie, Host: `evil.example:${port}` })],
    [421, await read({ ...own, Cookie, Host: `127.0.0.1:${port}` })],
    [403, await read({ ...own, Cookie, "Sec-Fetch-Site": "same-site" })],
    [403, await read({ Host: own.Host, Cookie })],
    [401, await read({ ...own, Cookie: `${Cookie}x` })],
    [405, await send(port, "POST", "/data/board", { ...login, Cookie })],
    [404, await send(port, "GET", "/v1/projects/proj-1/work", { ...own, Cookie })],
    [404, await send(port, "GET", "/../package.json", { ...own, Cookie })],
  ] as const;
  for (const [status, reply] of refused) {
    assert.equal(reply.status, status);
    assert.doesNotMatch(reply.body, /EX-1/);
  }
  const page = await send(port, "GET", "/", { Host: own.Host });
  for (const { body, headers } of [page, good, ...refused.map(([, reply]) => reply)])
    assert.ok(!JSON.stringify([body, headers]).includes(LOGIN));
  assert.match(
    String(page.headers["content-security-policy"]),
    /default-src 'none'; script-src 'self'; style-src 'self';/,
  );

  // Five wrong tries end a code, so nobody can guess one.
  const next = newCode();
  for (let tries = 0; tries < 5; tries += 1) assert.equal((await enter("AAAA-AAAA")).status, 403);
  assert.equal((await enter(next)).status, 403);

  // Neither the code nor the session can be read from the folder, and a restart signs nobody out.
  const stored = readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8"));
  assert.ok(!stored.join().includes(Cookie.split("=")[1] ?? ""));
  const closed = once(first, "close");
  first.kill("SIGTERM");
  assert.deepEqual(await closed, [0, null]);
  await board.start();
  assert.equal((await read({ ...own, Cookie })).status, 200);
});

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Why: the owner decides by what this page says. It must name what waits for them, and must never say that nothing
// does when it can't know.
test("the page shows what waits for the owner, and says so when it no longer knows", {
  timeout: 120_000,
}, async (t) => {
  const board = await setup(t);
  await board.start();
  // The installed browser: a download of one would cost every test run more than all the rest.
  const browser: Browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // The browser itself reports the answers before the login.
    if (message.type() === "error" && !/status of 40[13]/.test(message.text())) problems.push(message.text());
  });
  const clean = async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]),
      [],
    );
  };

  await page.goto(board.address);
  await page.getByLabel("One-time code").fill("AAAA-AAAA");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("There is no valid code now").waitFor();
  await clean();
  await page.getByLabel("One-time code").fill(board.newCode());
  await page.keyboard.press("Enter");

  const region = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { name }) });
  const approvals = region("Waits for your approval").getByRole("listitem");
  const critical = approvals.filter({ hasText: "EX-2" });
  await critical.getByText("Critical change", { exact: true }).waitFor();
  await critical.getByText("A revert does not bring the data back.").waitFor();
  await critical.getByText("approve appr-2").waitFor();
  await approvals.filter({ hasText: "EX-3" }).getByText("Not a critical change").waitFor();
  assert.equal(await page.title(), "(2) Factory board");
  const look = region("Needs a look");
  await look.filter({ hasText: "EX-4" }).getByText("The agent has a question.").waitFor();
  await look.getByText("A check failed: unit_test. Run it again at the code host.").waitFor();
  await look.getByText("The work has not begun. Check that the factory's worker runs.").waitFor();
  await region("Under way").getByText("An agent works on the change.").waitFor();
  await region("State unknown").getByText("EX-9").waitFor();
  // A title is text, whatever is in it.
  await region("Under way").getByText("<img src=x onerror=alert(1)>").waitFor();
  assert.equal(await page.getByText("Move the settings page").isVisible(), false);
  await page.locator("summary").press("Enter");
  await page.getByText("Reason: ci_failed").waitFor();
  await clean();
  await page.setViewportSize({ width: 400, height: 800 });
  assert.equal(await sidewaysScroll(page), 0);
  await clean();
  assert.deepEqual(problems, []);

  await board.answers("no-inbox");
  await page.getByText("Unknown: the inbox can't be read, so an approval may be waiting.").waitFor();
  await board.answers("empty");
  await page.getByText("No approval waits for you.").waitFor();
  await board.answers("revoked");
  await page.getByText("The factory no longer accepts the board's login.").waitFor();
  await page.getByText("None was waiting then. Whether one waits now is unknown.").waitFor();
  assert.equal(await page.getByText("No approval waits for you.").count(), 0);
  await clean();
});
