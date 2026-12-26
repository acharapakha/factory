import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium, type Page } from "playwright-core";

const MAIN = join(import.meta.dirname, "../src/main.ts");

async function lineOf(child: ChildProcess, starts: string): Promise<string> {
  assert.ok(child.stdout);
  for await (const line of createInterface({ input: child.stdout })) if (line.startsWith(starts)) return line;
  return assert.fail(`It ended without "${starts}"`);
}

/** The board in a real browser, signed in, with a stand-in for the factory whose tracker a test can change. */
async function setup(t: TestContext) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "queue-")));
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
    import { queueAnswers } from "./tests/fixtures/queue-answers.ts";
    const { options, bindings } = boardFixture(queueAnswers());
    const server = await startHttp(options, bindings);
    console.log("API " + server.address().port);
  `;
  const api = lives(
    spawn(process.execPath, ["--input-type=module", "--eval", code], {
      cwd: join(import.meta.dirname, "../../api"),
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    }),
  );
  const apiPort = (await lineOf(api, "API ")).slice(4);
  const free = createServer().listen(0, "127.0.0.1");
  await once(free, "listening");
  const at = free.address();
  const port = typeof at === "object" && at ? at.port : 0;
  await new Promise((done) => free.close(done));
  const env = {
    PATH: process.env.PATH,
    FACTORY_API_URL: `http://127.0.0.1:${apiPort}`,
    FACTORY_TOKEN: "synthetic-alice",
    FACTORY_PROJECT: "proj-1",
    FACTORY_BOARD_PORT: String(port),
    FACTORY_BOARD_ROOT: join(folder, "board"),
  };
  await lineOf(lives(spawn(process.execPath, [MAIN], { env, stdio: ["ignore", "pipe", "inherit"] })), "Board ready: ");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const address = `http://factory.localhost:${port}`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: address });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/data/queue")) asked.push(pathname);
  });
  await page.clock.install();
  await page.goto(address);
  const made = execFileSync(process.execPath, [MAIN, "code"], { env, encoding: "utf8" });
  await page.getByLabel("One-time code").fill(/[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(made)?.[0] ?? "");
  await page.keyboard.press("Enter");
  const queue = page.locator("section").filter({ has: page.getByRole("heading", { name: /^Tickets to do/ }) });
  await queue.waitFor();
  return {
    page,
    queue,
    asked,
    async answers(scenario: string) {
      const changed = once(api, "message");
      api.send(scenario);
      await changed;
      // The next question of the page comes a while after its last answer.
      await page.clock.runFor(11_000);
      // The factory's clock was not turned forward, and to a page that is ahead of it every answer is old.
      await page.clock.setSystemTime(new Date());
    },
  };
}

async function clean(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(
    violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]),
    [],
  );
  const beyond = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(beyond, 0, "it scrolls sideways");
}

// Why: from this list the owner picks what to start. A ticket that waits must not look ready, one that waits for ever
// must be seen with the reason, and nobody should start what already runs.
test("the queue shows what is ready, and what every other ticket waits for", { timeout: 120_000 }, async (t) => {
  const { page, queue, answers } = await setup(t);
  const cards = queue.locator(".card");
  await cards.first().waitFor();
  // EX-1 is marked as to do as well, but the factory works on it, so it has no card.
  await queue.getByText("Already in progress, in Linear or in this factory: 2.").waitFor();
  assert.deepEqual(
    (await cards.locator("h4 code").allTextContents()).join(" "),
    "EX-31 EX-32 EX-33 EX-35 EX-36 EX-37 EX-38 EX-39 EX-41",
  );
  const look = "▲ Somebody should look";
  assert.deepEqual(await cards.locator(".stateWord").allTextContents(), [
    ...Array(2).fill("○ Ready"),
    ...Array(2).fill("◷ Waiting"),
    ...Array(4).fill(look),
    "◷ Waiting",
  ]);
  const circle = "These tickets wait for each other: EX-37, EX-38, EX-39. Somebody has to remove one link.";
  assert.deepEqual(await cards.filter({ hasText: circle }).locator("h4 code").allTextContents(), [
    "EX-37",
    "EX-38",
    "EX-39",
  ]);
  const waits = (key: string) => queue.getByRole("list", { name: `${key} waits for` }).getByRole("listitem");
  const texts = async (key: string) =>
    (await waits(key).allInnerTexts()).map((text) => text.replace(/^▸/, "").replace(/\s+/g, " ").trim());
  assert.deepEqual(await texts("EX-33"), [
    "EX-31 Let a person leave a project ○ Ready to pick up",
    "EX-34 Store the invoices ● In progress",
  ]);
  assert.deepEqual(await texts("EX-35"), [
    "EX-33 Send the invoice as a file ◷ Waits for others itself",
    "EX-90 ◷ Open",
  ]);
  assert.deepEqual(await texts("EX-36"), [
    "EX-91 ▲ Cancelled, so it was never done. Somebody should look.",
    "EX-92 ▲ Its state is unknown. Somebody should look.",
  ]);
  await cards.filter({ hasText: "EX-33" }).getByText("Waits for 2 tickets. 1 more is done.").waitFor();
  await queue.getByText(/^As of \d\d:\d\d, 3 min ago\./).waitFor();

  await cards.first().getByText("Priority: urgent. Created 31 h ago.").waitFor();

  // A title is text, and a link leads to the tracker or is not there.
  await queue.getByText("<img src=x onerror=alert(1)>").waitFor();
  const links = await queue.locator('a[target="_blank"]').evaluateAll((all) => all.map((a) => a.getAttribute("href")));
  assert.equal(links.length, 8);
  for (const link of links) assert.match(link ?? "", /^https:\/\/linear\.app\/example\//);

  const first = cards.first();
  assert.equal(await queue.locator("pre").count(), 0);
  // Nothing is open now. The board hasn't read the oldest items, but only the one started last can be open.
  await answers("all-ended");

  // By keyboard: copy the command, and go to a ticket that waits.
  await first.getByRole("button", { name: "Copy the command that starts EX-31" }).press("Enter");
  await first.getByText("Copied.").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "node apps/cli/src/main.ts --project proj-1 start EX-31",
  );
  await first.getByRole("link", { name: "EX-33", exact: true }).press("Enter");
  assert.equal(await page.evaluate(() => document.querySelector(":target")?.id), "ticket-EX-33");
  assert.equal(await queue.getByText(/next/i).count(), 0, "nothing says what is started next");

  await clean(page);
  await page.setViewportSize({ width: 400, height: 800 });
  await clean(page);
});

// Why: a queue that is old, cut or missing must not be taken for the whole present one.
test("the queue says how old and how complete it is, and what a failed question means", {
  timeout: 120_000,
}, async (t) => {
  const { page, queue, answers } = await setup(t);
  await answers("sixty");
  await queue.getByText("The list is not complete.").waitFor();
  assert.equal(await queue.locator(".card").count(), 60);
  await queue.getByRole("heading", { name: "Ready to pick up 20+" }).waitFor();
  await clean(page);
  await page.setViewportSize({ width: 400, height: 800 });
  await clean(page);
  await answers("tracker-failed");
  await queue
    .getByText(/^Linear gave no answer at the last question, 4 min ago\. It took too long\. .* from before that/)
    .waitFor();
  await queue.getByText(/^Old: this is how it was at .* 1 h 15 min ago\./).waitFor();
  await queue.getByRole("heading", { name: "Were ready then 2" }).waitFor();
  assert.equal(await queue.getByText("○ Ready").count(), 0);
  await clean(page);
  await answers("queue-away");
  await queue.getByText("The board can't read the queue at the moment. This is its last answer.").waitFor();
  assert.ok((await queue.locator(".card").count()) > 0);
  await answers("first-question");
  await queue.getByText("Linear is being asked.").waitFor();
  assert.equal(await queue.getByText(/^No ticket/).count(), 0);
  await answers("no-tickets");
  await queue.getByText("No ticket is left to do in Linear.").waitFor();
  await answers("no-tracker");
  await queue.getByText("This project has no ticket tracker that the factory can read.").waitFor();
});

// Why: a command that is shown says "you can start this now". A page that doesn't know it must not say it.
test("a command is there only while the page knows how it is now", { timeout: 120_000 }, async (t) => {
  const { page, queue, answers } = await setup(t);
  const commands = queue.locator("pre");
  const usual = async () => {
    await answers("all-read");
    await commands.first().waitFor();
    assert.equal(await commands.count(), 3);
  };
  for (const scenario of ["old", "just-failed", "queue-away", "no-work-list"]) {
    await usual();
    await answers(scenario);
    await queue.getByText("Whether one of these can be started now is unknown").waitFor();
    assert.equal(await commands.count(), 0, scenario);
  }
  // The factory works on one ticket of a project at a time and would refuse the start of another one.
  for (const [scenario, says] of [
    ["one-open", "EX-1 is at work."],
    ["one-stopped", "EX-2 needs you first."],
    ["one-stopping", "EX-2 is being cancelled."],
  ] as const) {
    await usual();
    await answers(scenario);
    await queue.getByText(`${says} The next ticket can be started when it has ended.`, { exact: true }).waitFor();
    assert.equal(await commands.count(), 0);
    assert.ok((await queue.getByText("○ Ready", { exact: true }).count()) >= 2);
  }
  // The board's server was started anew for another project, and the queue on the page is still the old one's.
  await usual();
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (path, init) => {
      if (path !== "/data/board") return new Promise(() => {});
      const board = await (await real(path, init)).json();
      return Response.json({ ...board, projectId: "proj-2" });
    };
  });
  await page.locator("header").getByText("proj-2").waitFor();
  assert.equal((await commands.count()) + (await queue.locator(".card").count()), 0);
});

// Why: the page changes by itself. Whoever uses it by keyboard or by ear must not lose the place or miss the change.
test("a new answer keeps the place and says the new numbers", { timeout: 120_000 }, async (t) => {
  const { page, queue, answers } = await setup(t);
  const spoken = queue.locator(".spoken");
  const place = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  await answers("all-read");
  await queue.getByRole("button", { name: "Copy the command that starts EX-31" }).focus();
  assert.match(await spoken.innerText(), /^3 tickets ready to pick up, 7 waiting$/);
  await answers("one-waits");
  await queue.getByText("2 tickets ready to pick up, 8 waiting").waitFor();
  assert.equal(await place(), "ticket-EX-31");
  await answers("no-tickets");
  await queue.getByText("0 tickets ready to pick up, 0 waiting").waitFor();
  assert.equal(await place(), "H2");
});

// Why: each question to the tracker uses up a part of the owner's plan.
test("only the button asks for a new answer, and a page out of sight asks nothing", { timeout: 120_000 }, async (t) => {
  const { page, queue, asked } = await setup(t);
  const button = queue.getByRole("button", { name: "Ask Linear now" });
  await queue
    .getByText(/3 min ago/)
    .first()
    .waitFor();
  const settled = () => page.waitForLoadState("networkidle");
  const presses = () => asked.filter((path) => path.endsWith("/now")).length;
  await button.press("Enter");
  await queue.getByText(/^As of .* just now\./).waitFor();
  await settled();
  assert.equal(presses(), 1);
  assert.equal(await button.evaluate((element) => element === document.activeElement), true);
  await button.press("Enter");
  await queue.getByText("Linear was asked less than a minute ago.").waitFor();
  await settled();
  assert.equal(presses(), 2);
  await button.press("Enter");
  await settled();
  assert.equal(presses(), 2);

  const pressed = asked.length;
  await page.clock.runFor(60_000);
  await settled();
  assert.ok(asked.length > pressed);
  assert.deepEqual([...new Set(asked.slice(pressed))], ["/data/queue"]);

  const sight = (state: "hidden" | "visible") =>
    page.evaluate((now) => {
      Object.defineProperty(document, "hidden", { configurable: true, value: now === "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await settled();
  await sight("hidden");
  const before = asked.length;
  await page.clock.runFor(10 * 60_000);
  await settled();
  assert.equal(asked.length, before);
  const again = page.waitForRequest(/\/data\/queue$/);
  await sight("visible");
  await again;
});
