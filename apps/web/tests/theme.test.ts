import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildTokensCss,
  contrastRatio,
  DEFAULT_THEME_ID,
  isThemeId,
  THEME_IDS,
  THEME_STORAGE_KEY,
  themeBootScript,
  themePairs,
} from "../src/page/themes.ts";
import { pageFiles } from "../src/page-files.ts";

const PAGE_DIR = join(import.meta.dirname, "../src/page");

// Why: both themes come from one token file, and the pre-built stylesheet served under strict CSP must never drift from it.
test("tokens.css matches the CSS generated from tokens.json and Astryx defineTheme", () => {
  assert.deepEqual(THEME_IDS, ["solarized-dark", "paper"]);
  assert.equal(DEFAULT_THEME_ID, "solarized-dark");
  assert.equal(isThemeId("solarized-dark"), true);
  assert.equal(isThemeId("paper"), true);
  assert.equal(isThemeId("system"), false);
  assert.equal(isThemeId(null), false);

  const onDisk = readFileSync(join(PAGE_DIR, "tokens.css"), "utf8");
  assert.equal(onDisk, buildTokensCss());
});

// Why: every text and control pair across both themes must stay legible without relying on eye judgment.
test("every text pair in both themes has contrast at least 4.5:1 and every UI indicator at least 3:1", () => {
  const pairs = themePairs();
  assert.ok(pairs.length >= 40);
  for (const pair of pairs) {
    const ratio = contrastRatio(pair.fg, pair.bg);
    const floor = pair.kind === "text" ? 4.5 : 3;
    assert.ok(
      ratio >= floor,
      `${pair.themeId} ${pair.label}: ${pair.fg} on ${pair.bg} is ${ratio.toFixed(2)}:1 (needs ${floor}:1)`,
    );
  }
});

// Why: the boot script runs in <head> before first paint so a stored choice never flashes and system preference never overrides the default.
test("the head boot script restores a saved theme before paint and never follows the system", () => {
  const run = (stored: string | null | "throw") => {
    const dataset: Record<string, string> = { theme: "dark", astryxTheme: "solarized-dark" };
    const metas: Record<string, string> = { "color-scheme": "dark", "theme-color": "#002b36" };
    const fn = new Function("document", "localStorage", themeBootScript());
    fn(
      {
        documentElement: { dataset },
        querySelector: (sel: string) => {
          const name = /name="([^"]+)"/.exec(sel)?.[1];
          return name
            ? {
                setAttribute: (_attr: string, value: string) => {
                  metas[name] = value;
                },
              }
            : null;
        },
      },
      {
        getItem: (key: string) => {
          assert.equal(key, THEME_STORAGE_KEY);
          if (stored === "throw") throw new Error("storage blocked");
          return stored;
        },
      },
    );
    return { dataset, metas };
  };

  assert.deepEqual(run(null), {
    dataset: { theme: "dark", astryxTheme: "solarized-dark" },
    metas: { "color-scheme": "dark", "theme-color": "#002b36" },
  });
  assert.deepEqual(run("paper"), {
    dataset: { theme: "light", astryxTheme: "paper" },
    metas: { "color-scheme": "light", "theme-color": "#ffffff" },
  });
  assert.deepEqual(run("solarized-dark"), {
    dataset: { theme: "dark", astryxTheme: "solarized-dark" },
    metas: { "color-scheme": "dark", "theme-color": "#002b36" },
  });
  assert.deepEqual(run("unknown-theme"), {
    dataset: { theme: "dark", astryxTheme: "solarized-dark" },
    metas: { "color-scheme": "dark", "theme-color": "#002b36" },
  });
  assert.deepEqual(run("throw"), {
    dataset: { theme: "dark", astryxTheme: "solarized-dark" },
    metas: { "color-scheme": "dark", "theme-color": "#002b36" },
  });
  assert.doesNotMatch(themeBootScript(), /prefers-color-scheme|matchMedia/);
});

// Why: colors come from one source only, and the built page applies the saved theme via an external head script that keeps CSP intact.
test("page stylesheets hold no literal colors and the built page serves /theme.js without inline scripts", async () => {
  for (const name of ["board.css", "queue.css"]) {
    const css = readFileSync(join(PAGE_DIR, name), "utf8");
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, `${name} still holds a literal color`);
  }

  const built = await pageFiles();
  const boot = built.get("/theme.js");
  assert.ok(boot, "missing /theme.js");
  assert.equal(boot.type, "text/javascript; charset=utf-8");
  assert.equal(Buffer.from(boot.bytes).toString("utf8"), themeBootScript());

  const html = Buffer.from(built.get("/")?.bytes ?? []).toString("utf8");
  assert.match(html, /data-astryx-theme="solarized-dark"/);
  assert.match(html, /<script src="\/theme\.js"><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /<style\b/i);
});
