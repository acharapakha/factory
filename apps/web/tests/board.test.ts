import assert from "node:assert/strict";
import { type ChildProcess, execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer as createHttpServer, request, type ServerResponse } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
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
  const start = async (more: Record<string, string> = {}) => {
    const child = lives(
      spawn(process.execPath, [MAIN], { env: { ...env, ...more }, stdio: ["ignore", "pipe", "inherit"] }),
    );
    await firstLine(child, "Board ready: ");
    return child;
  };
  return {
    port,
    address: `http://factory.localhost:${port}`,
    folder: env.FACTORY_BOARD_ROOT,
    start,
    newCodeLater: () => promisify(execFile)(process.execPath, [MAIN, "code"], { env }),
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
  const { port, address, folder, newCode, newCodeLater } = board;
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
  const { key } = JSON.parse(entered.body);
  const [set] = entered.headers["set-cookie"] ?? [];
  assert.match(set ?? "", /; HttpOnly; SameSite=Strict; /);
  const Cookie = set?.split(";")[0] ?? "";
  assert.equal((await enter(code)).status, 403, "a code works once");
  const signedIn = { ...own, Cookie, "X-Board-Key": key };

  const good = await read(signedIn);
  assert.equal(good.status, 200);
  assert.equal(JSON.parse(good.body).items.length, 12);
  const refused = [
    [421, await read({ ...signedIn, Host: `evil.example:${port}` })],
    [421, await read({ ...signedIn, Host: `127.0.0.1:${port}` })],
    [403, await read({ ...signedIn, "Sec-Fetch-Site": "same-site" })],
    [403, await read({ Host: own.Host, Cookie, "X-Board-Key": key })],
    [401, await read({ ...signedIn, Cookie: `${Cookie}x` })],
    // Another program on this machine that serves the same name gets the cookie, and only that.
    [401, await read({ ...own, Cookie })],
    [401, await read({ ...own, Cookie, "X-Board-Key": "x" })],
    [401, await send(port, "GET", "/data/approvals/appr-2", { ...own, Cookie })],
    [403, await send(port, "GET", "/data/approvals/appr-2", { ...signedIn, "Sec-Fetch-Site": "cross-site" })],
    [404, await send(port, "GET", "/data/approvals/..%2Fcapabilities", signedIn)],
    [405, await send(port, "POST", "/data/board", { ...signedIn, ...login })],
    [404, await send(port, "GET", "/v1/projects/proj-1/work", signedIn)],
    [404, await send(port, "GET", "/../package.json", signedIn)],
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

  // While one program changes the code, another waits. Else a sign-in could remove the code that was just made.
  const lock = new DatabaseSync(join(folder, "lock"));
  lock.exec("BEGIN EXCLUSIVE");
  let free = false;
  const made = newCodeLater().then(() => free);
  await setTimeout(1_000);
  free = true;
  lock.close();
  assert.equal(await made, true, "a code was made while another change was under way");

  // Neither the code nor the session can be read from the folder, and a restart signs nobody out.
  const stored = readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8"));
  assert.ok(!stored.join().includes(Cookie.split("=")[1] ?? ""));
  const closed = once(first, "close");
  first.kill("SIGTERM");
  assert.deepEqual(await closed, [0, null]);
  await board.start();
  assert.equal((await read(signedIn)).status, 200);
});

// Why: a slow factory would get slower with every open tab, if each of them started a question of its own.
test("all tabs share one question for as long as the factory takes", { timeout: 60_000 }, async (t) => {
  const { port, address, start, newCode } = await setup(t);
  const asked: ServerResponse[] = [];
  const slow = createHttpServer((_, response) => {
    asked.push(response);
    slow.emit("asked");
  }).listen(0, "127.0.0.1");
  t.after(() => slow.close());
  await once(slow, "listening");
  const at = slow.address();
  assert.ok(at && typeof at === "object");
  await start({ FACTORY_API_URL: `http://127.0.0.1:${at.port}` });
  const own = { Host: `factory.localhost:${port}`, "Sec-Fetch-Site": "same-origin" };
  const login = { ...own, Origin: address, "Content-Type": "application/json" };
  const entered = await send(port, "POST", "/login", login, JSON.stringify({ code: newCode() }));
  const Cookie = entered.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  const read = () => send(port, "GET", "/data/board", { ...own, Cookie, "X-Board-Key": JSON.parse(entered.body).key });
  const first = read();
  await once(slow, "asked");
  // Longer than a finished answer is kept.
  await setTimeout(4_500);
  const second = read();
  await setTimeout(500);
  assert.equal(asked.length, 1);
  asked[0]?.writeHead(500).end();
  for (const { status, body } of await Promise.all([first, second]))
    assert.deepEqual([status, JSON.parse(body)], [502, { problem: "no_answer" }]);
});

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The board in the installed browser, signed in: a download of one would cost more than all the rest. */
async function opened(t: TestContext) {
  const board = await setup(t);
  await board.start();
  const browser: Browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const clean = async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]),
      [],
    );
  };
  return { board, browser, context, page, clean };
}

// Why: the owner decides by what this page says. It must name what waits for them, and must never say that nothing
// does when it can't know.
test("the page shows what waits for the owner, and says so when it no longer knows", {
  timeout: 120_000,
}, async (t) => {
  const { board, browser, context, page, clean } = await opened(t);
  /** Every file that the browser loads from the board. */
  const loaded = new Set<string>();
  const problems: string[] = [];
  page.on("response", (response) => loaded.add(response.url()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // The browser itself reports the answers before the login.
    if (message.type() === "error" && !/status of 40[13]/.test(message.text())) problems.push(message.text());
  });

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
  assert.equal(await page.getByText("approve appr-2").count(), 0, "a decision comes after the change was read");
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
  const files = [...loaded].filter((url) => !url.endsWith("/login") && !url.endsWith("/data/board"));
  assert.ok(files.length > 2 && files.some((url) => url.endsWith(".js")));
  for (const url of files) {
    const { pathname, host } = new URL(url);
    assert.equal(host, new URL(board.address).host);
    const { status, body } = await send(board.port, "GET", pathname, { Host: host });
    assert.equal(status, 200);
    assert.ok(!body.includes(LOGIN), `${pathname} holds the factory's login`);
  }

  // A page that comes back after hours says so at once, before any answer and before its clock ticks again.
  // The clock belongs to a whole context, so this page gets its own, signed in as the first.
  const asleep = await browser.newContext({ storageState: await context.storageState() });
  const slept = await asleep.newPage();
  await slept.clock.install();
  await slept.goto(board.address);
  await slept.getByText("Critical change", { exact: true }).waitFor();
  await slept.route("**/data/board", () => {});
  await slept.clock.pauseAt(Date.now() + 1_000);
  await slept.clock.setSystemTime(Date.now() + 3 * 3_600_000);
  assert.equal(await slept.getByText(/^Old: /).count(), 0);
  await slept.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await slept
    .getByText("Old: this is how it was 2 h 59 min ago")
    .or(slept.getByText(/^Old: .* 3 h 0 min/))
    .waitFor();
  await asleep.close();

  await board.answers("no-inbox");
  await page.getByText("Unknown: the inbox can't be read, so an approval may be waiting.").waitFor();
  // The numbers are heard as well as seen.
  const spoken = page.getByRole("status");
  await board.answers("usual");
  await spoken.getByText("2 approvals wait for you").waitFor({ state: "attached" });
  await board.answers("all-ended");
  await spoken.getByText("0 approvals wait for you").waitFor({ state: "attached" });
  const none = /^None of the 3 tickets that were started last is under way\. An older one can still be open\.$/;
  await region("Under way").getByText(none).waitFor();
  assert.equal(await page.getByText("Nothing is under way.").count(), 0);
  await board.answers("empty");
  await page.getByText("No approval waits for you.").waitFor();
  await board.answers("revoked");
  await page.getByText("The factory no longer accepts the board's login.").waitFor();
  await page.getByText("None was waiting then. Whether one waits now is unknown.").waitFor();
  assert.equal(await page.getByText("No approval waits for you.").count(), 0);
  await clean();
});

// Why: after this page the owner runs a command that can't be taken back. What they read has to be the change that the
// command asks about, all of it or with a word about what is missing, and only as long as it waits.
test("an item shows the exact change its approval is about, and no command once that is not sure", {
  timeout: 180_000,
}, async (t) => {
  const { board, context, page, clean } = await opened(t);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: board.address });
  await page.goto(board.address);
  await page.getByLabel("One-time code").fill(board.newCode());
  await page.keyboard.press("Enter");
  // By keyboard alone, to the first card and into it.
  await page.getByRole("link", { name: "EX-2 Drop the old audit columns" }).waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const heading = page.getByRole("heading", { level: 1 });
  await heading.getByText("Drop the old audit columns").waitFor();
  assert.equal(await heading.evaluate((element) => element === document.activeElement), true);

  const copy = page.getByRole("button", { name: "Copy the command" });
  await copy.waitFor();
  const lines = await page
    .locator("section", { hasText: "The exact change" })
    .locator(".lines > div")
    .allTextContents();
  assert.ok(lines.includes("!+drop table audit_old; -- \\u{202e}elbat a ton\\u{200b}"));
  assert.ok(lines.includes("!+\\x{ff}"));
  assert.ok(lines.includes(" <script>alert(1)</script>"));
  assert.ok(lines.some((line) => line.startsWith("BINARY FILE") && line.endsWith("ITS CONTENT IS NOT SHOWN.")));
  assert.doesNotMatch(await page.locator("body").innerText(), /[^\P{Cc}\n\t]|\p{Cf}/u);
  await page.getByText("the content of 1 binary file").waitFor();
  await page.getByText(/^End of the change: \d+ bytes of commit [0-9a-f]{40}\.$/).waitFor();
  await page.getByText("db/2.sql", { exact: true }).waitFor();
  await copy.press("Enter");
  await page.getByText("Copied.").waitFor();
  const command = "node apps/cli/src/main.ts --project proj-1 approve appr-2";
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), command);
  const digest = page.getByText(/^sha256:[0-9a-f]{64}$/);
  const before = await digest.textContent();
  await clean();
  await page.setViewportSize({ width: 400, height: 800 });
  assert.equal(await sidewaysScroll(page), 0);
  await clean();

  // The request is replaced, then decided, while the page is open.
  await board.answers("changed");
  await page.getByText("The request changed while this page was open.").waitFor();
  await copy.waitFor();
  assert.notEqual(await digest.textContent(), before);
  await board.answers("decided");
  await page.getByText("The request that stood here no longer waits.").waitFor();
  assert.equal(await page.getByText("appr-2").count(), 0);
  assert.equal(await page.getByText("The exact change").count(), 0);

  // The way back ends where it began.
  await page.getByRole("link", { name: "Back to the board" }).press("Enter");
  await page.getByRole("heading", { level: 1, name: "Factory board" }).waitFor();
  assert.match(String(await page.evaluate(() => document.activeElement?.textContent)), /^EX-2 /);

  // No command when the change can't be read, is another one, can't be decided, or when nobody knows any more.
  const open = async () => {
    await page.goto(`${board.address}/#/items/item-2`);
    await page.reload();
  };
  for (const [scenario, says] of [
    ["no-change", "The change can't be read at the moment, so nothing of it is shown."],
    ["other-change", "What the factory sent is not the change that this approval is about"],
    ["undecidable", "The factory takes no decision on this now."],
    ["no-inbox", "Unknown: the inbox can't be read in full, so an approval may be waiting."],
  ] as const) {
    await board.answers(scenario);
    await open();
    await page.getByText(says).waitFor();
    assert.equal(await copy.count(), 0, scenario);
    assert.equal(await page.getByText("something else").count(), 0);
    assert.equal(await page.getByText("End of the change").count(), scenario === "undecidable" ? 1 : 0);
  }
  await board.answers("usual");
  await copy.waitFor();
  await board.answers("revoked");
  await page.getByText("Whether this still waits is unknown at the moment").waitFor();
  assert.equal(await copy.count(), 0);

  // A change that is too long says so above and below, and never that it ends.
  await board.answers("usual");
  await page.goto(`${board.address}/#/items/item-3`);
  await page.getByText("You have not seen the whole change here: 1002 lines are missing.").waitFor();
  assert.equal(await page.getByText("Only the first 5000 of 6002 lines are here.").count(), 2);
  assert.equal(await page.getByText("End of the change").count(), 0);
});

// Why: the terminal and the page must show the same change alike. A client app can't import the other one's file.
test("the page writes out hidden signs with the same code as the terminal", () => {
  const [web, cli] = ["../src/change-text.ts", "../../cli/src/change-text.ts"].map((path) =>
    readFileSync(join(import.meta.dirname, path), "utf8"),
  );
  assert.equal(web, cli);
});
