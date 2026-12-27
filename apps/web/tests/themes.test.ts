import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { SLIDE_RULES_ID, slideRulesCss } from "../node_modules/@astryxdesign/core/dist/Layer/layerSlideRules.js";
import { pageFiles } from "../src/main.ts";
import tokens from "../tokens.json" with { type: "json" };

test("the command still starts when the page cannot load Astryx", () => {
  const script = `
    import { registerHooks } from "node:module";
    registerHooks({ resolve(id, context, next) {
      if (id.startsWith("@astryxdesign/")) throw new Error("Missing Astryx");
      return next(id, context);
    } });
  `;
  assert.match(
    execFileSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(script)}`, "src/main.ts", "--help"],
      {
        cwd: new URL("../", import.meta.url),
        encoding: "utf8",
      },
    ),
    /Usage: factory-web/,
  );
});

test("the page build takes its first paint, card colors and dimensions from the current tokens", async () => {
  const original = structuredClone(tokens);
  try {
    tokens.defaultTheme = "paper";
    tokens.themes.paper.colors.status.running.text = "#123456";
    tokens.typography.sizePx.body = 18;
    tokens.spacingPx.card = 21;
    tokens.sizePx.focusWidth = 4;
    const files = await pageFiles();
    const html = files.get("/")?.bytes.toString() ?? "";
    // Astryx would otherwise try to install an inline style when a button mounts.
    const sheet = html.match(/<link[^>]*rel="stylesheet"[^>]*href="\/theme\.css"[^>]*>/)?.[0];
    assert.ok(sheet?.includes(`id="${SLIDE_RULES_ID}"`));
    const css = files.get("/theme.css")?.bytes.toString() ?? "";
    assert.ok(css.includes(slideRulesCss()));
    assert.match(css, /--state-working-word: #123456;/);
    assert.match(css, /--body-size: 112\.5%;/);
    assert.match(css, /--spacing-card: 21px;/);
    assert.match(css, /--focus-outline-width: 4px;/);
    const dataset: Record<string, string> = {};
    const document = { documentElement: { dataset }, querySelector: () => null };
    runInNewContext(files.get("/theme.js")?.bytes.toString() ?? "", { document });
    assert.equal(dataset.astryxTheme, "paper");
  } finally {
    Object.assign(tokens, original);
  }
});

const native = new URL("../../apple/tokens.json", import.meta.url);
test("shared theme values agree with Apple", { skip: !existsSync(native) }, () => {
  const {
    // The width of a zero relative to ordinary letters depends on the web font stack.
    typography: { fontFamily, proseLineLengthCh, ...typography },
    ...shared
  } = tokens;
  assert.partialDeepStrictEqual(JSON.parse(readFileSync(native, "utf8")), { ...shared, typography });
});
