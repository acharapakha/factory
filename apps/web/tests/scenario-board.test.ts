import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { test } from "node:test";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright-core";
import { build } from "vite";

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const WEB_ROOT = join(import.meta.dirname, "..");

const SCENARIO_ENTRY = `
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./board.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { attachBrowser, createBoardController } from "./controller.ts";
import { scenarioSource } from "./scenario-source.ts";
import {
  DIGEST_B,
  openApproval,
  sampleApprovalDetail,
  sampleBoard,
  sampleQueue,
  sampleUsage,
} from "../../tests/examples.ts";

let refreshed = false;
const now = Date.now();
const asOf = new Date(now).toISOString();
const source = scenarioSource({
  initial: {
    board: sampleBoard({ asOf }),
    approvals: { "appr-2": sampleApprovalDetail() },
    usage: { "item-2": sampleUsage },
    queue: (askNow) => {
      if (askNow) refreshed = true;
      return sampleQueue({
        at: new Date(now - (refreshed ? 0 : 3 * 60_000)).toISOString(),
        ...(refreshed && { refreshFrom: new Date(now + 60_000).toISOString() }),
      });
    },
  },
  now,
  signInCode: "ABCD-EFGH",
});

const controller = createBoardController(source);
attachBrowser(controller);

Object.defineProperty(window, "__scenario", {
  value: {
    replaceApproval() {
      source.update({
        board: sampleBoard({ asOf: new Date().toISOString(), approvals: [openApproval({ scopeDigest: DIGEST_B })] }),
        approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_B }) },
      });
    },
    decideApproval() {
      source.update({
        board: sampleBoard({ asOf: new Date().toISOString(), approvals: [] }),
      });
    },
  },
});

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App controller={controller} />
    </StrictMode>,
  );
`;

async function buildScenarioFiles(): Promise<Map<string, { readonly type: string; readonly bytes: Uint8Array }>> {
  const built = await build({
    root: WEB_ROOT,
    configFile: false,
    logLevel: "error",
    build: { write: false, assetsInlineLimit: 0 },
    plugins: [
      {
        name: "scenario-entry",
        enforce: "pre",
        load(id) {
          return id === join(WEB_ROOT, "src/page/main.tsx") ? SCENARIO_ENTRY : undefined;
        },
      },
    ],
  });
  const files = new Map<string, { readonly type: string; readonly bytes: Uint8Array }>();
  for (const part of Array.isArray(built) ? built : "output" in built ? [built] : [])
    for (const file of part.output) {
      const type = TYPES[extname(file.fileName)];
      if (!type) throw new Error(`Unknown asset kind: ${file.fileName}`);
      const bytes = Buffer.from(file.type === "chunk" ? file.code : file.source);
      files.set(file.fileName === "index.html" ? "/" : `/${file.fileName}`, { type, bytes });
    }
  return files;
}

// Why: the views must work identically on ScenarioSource with zero HTTP API calls, proving the view/controller/source split.
test("the board renders and reacts to scripted events on ScenarioSource without any API calls", {
  timeout: 120_000,
}, async (t) => {
  const files = await buildScenarioFiles();
  const server = createServer((req, res) => {
    const file = files.get(req.url ?? "");
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": file.type }).end(file.bytes);
  }).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((done) => server.close(() => done())));
  await once(server, "listening");
  const at = server.address();
  assert.ok(at && typeof at === "object");
  const address = `http://127.0.0.1:${at.port}`;

  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const apiRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on("request", (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === "/login" || pathname.startsWith("/data/")) apiRequests.push(pathname);
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(address);

  // Sign-in runs purely through ScenarioSource.
  await page.getByLabel("One-time code").fill("XXXX-YYYY");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("This code is not right. Look at it again.").waitFor();
  await page.getByLabel("One-time code").fill("ABCD-EFGH");
  await page.keyboard.press("Enter");

  // Full board and queue render identically to LiveSource.
  await page.getByText("Critical change", { exact: true }).waitFor();
  await page.getByText("An agent works on the change.").waitFor();
  await page.getByRole("link", { name: "EX-3", exact: true }).waitFor();
  await page.getByText("Tickets to do in Linear").waitFor();
  await page.getByRole("heading", { name: "EX-31 Let a person leave a project" }).waitFor();

  // Open the approval item and verify diff, usage and command digest.
  await page.getByRole("link", { name: "EX-2 Drop the old audit columns" }).click();
  await page.getByText("+drop table audit_old;").waitFor();
  await page.getByText(/^Agent time: 14 min\. Tokens: 12,300 new input/).waitFor();
  await page
    .getByText(`node apps/cli/src/main.ts --project proj-1 approve appr-2 --digest sha256:${"a".repeat(64)}`, {
      exact: true,
    })
    .waitFor();

  // Scripted replacement arrives over ScenarioSource's changes() stream.
  await page.evaluate(() => {
    (window as unknown as { __scenario: { replaceApproval(): void } }).__scenario.replaceApproval();
  });
  await page
    .getByText(
      "The request changed while this page was open. Below stands the new one. Read it again. The code change is different.",
    )
    .waitFor();
  await page.getByText("+drop table invoices;").waitFor();
  await page
    .getByText(`node apps/cli/src/main.ts --project proj-1 approve appr-2 --digest sha256:${"b".repeat(64)}`, {
      exact: true,
    })
    .waitFor();

  // Scripted decision elsewhere clears the open request.
  await page.evaluate(() => {
    (window as unknown as { __scenario: { decideApproval(): void } }).__scenario.decideApproval();
  });
  await page.getByText("The request that stood here no longer waits. Don't use its command any more.").waitFor();
  assert.equal(await page.getByText("The exact change").count(), 0);

  // Back to board and refresh queue without HTTP API calls.
  await page.getByRole("link", { name: "Back to the board" }).click();
  await page.getByRole("button", { name: "Ask Linear now" }).click();
  await page.getByText(/^As of .* just now\./).waitFor();

  const { violations } = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(
    violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]),
    [],
  );
  assert.deepEqual(apiRequests, [], "no HTTP /login or /data/* requests were made");
  assert.deepEqual(pageErrors, []);
});
