// Black-box tests of the public-text check: `scan` over a text, and the CLI as CI runs it
// over a git repo. Leak samples are assembled at run time (the section sign as an escape,
// IDs joined from parts), so this file passes its own check.

import { describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PrivateKind, publicText, type Rule, scan, scanPrivate } from "./public-text.ts";

const SS = "\u00a7";
const id = (prefix: string, rest: string): string => `${prefix}-${rest}`;

/** Made-up names, joined at run time so this file passes its own check. */
const home = (root: string, name: string, slash = "/"): string => ["", root, name, "notes"].join(slash);
const identity = (pid: string, host: string): string => `${pid}@${host}`;
/** A string field of Temporal's binary format: its tag, its length, its bytes, the next tag. */
const field = (text: string): string => `\0\x1a${String.fromCharCode(text.length)}${text}\x22\x01`;
const base64 = (text: string): string => Buffer.from(text).toString("base64");

function withRepo(
  body: (dir: string, track: (...files: string[]) => void, check: () => { status: number; stdout: string }) => void,
): void {
  const dir = mkdtempSync(join(tmpdir(), "public-text-test-"));
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    let tracked: string[] = [];
    const track = (...files: string[]) => {
      tracked = (files.includes(".") ? readdirSync(dir) : files).sort();
    };
    const check = () => {
      const lines: string[] = [];
      const write = (line: string) => lines.push(line);
      const attributes = existsSync(".gitattributes") ? readFileSync(".gitattributes", "utf8") : "";
      const binary = (file: string) =>
        attributes.split("\n").some((line) => {
          const [pattern, attribute] = line.split(" ");
          return pattern?.startsWith("*.") && attribute === "binary" && file.endsWith(pattern.slice(1));
        });
      const status = publicText(tracked, binary, write, write);
      return { status, stdout: lines.join("\n") };
    };
    body(dir, track, check);
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("public text", () => {
  // Why: each private-reference form must fail the check, or agents keep adding that form
  // to the public repo unseen; the rule name tells the author which form they wrote.
  it("each private-reference form is caught, with its rule and line", () => {
    const cases: readonly (readonly [string, Rule])[] = [
      [`checked here (${SS}7)`, "section-sign"],
      [`see ${SS} 10.2`, "section-sign"],
      [`the generator (spec ${SS}8.3)`, "spec-section"],
      [`an extra mount (A8 ${SS}3.5)`, "design-doc"],
      [`sandbox images (P04 ${SS}7)`, "design-doc"],
      [`the done-when of ${id("P03", "T04")}`, "spec-ticket"],
      [`never inherited (${id("SR", "01")})`, "review-id"],
      [`setuid (${id("AG", "25")})`, "review-id"],
      [id("SF", "3"), "review-id"],
      [id("DQ", "12"), "review-id"],
      [id("G", "7"), "review-id"],
      [id("D", "40"), "review-id"],
      [`${id("P03", "T04")}_test`, "spec-ticket"],
      [`fix_${id("SR", "09")}_dns`, "review-id"],
    ];
    for (const [text, rule] of cases) {
      const findings = scan(`clean first line\n${text}\n`);
      expect(findings.length, text).toBe(1);
      expect(findings[0]?.rule, text).toBe(rule);
      expect(findings[0]?.line, text).toBe(2);
    }
  });

  // Why: public citations and our own public IDs must pass, or the check blocks honest text
  // and gets switched off.
  it("public standards, Linear tickets and ADR numbers pass", () => {
    const text = [
      `the same for every occurrence (RFC 9457 ${SS}3.1.3)`,
      `reserved (429, RFC 6585 ${SS}4)`,
      `RFC 9457, ${SS}3`,
      `RFC 9457 ${SS}3 and ${SS}4`,
      "Contracts: releases (ACH-51)",
      "decided in ADR-0002",
      "UTF-8, ES2024, sha-256",
    ].join("\n");
    expect(scan(text)).toStrictEqual([]);
  });

  // Why: a recording made on a developer's machine carries their name in each of these forms,
  // and once pushed to a public repo it cannot be taken back.
  it("a home folder and a machine's identity are caught in each form a recording has", () => {
    const cases: readonly (readonly [string, PrivateKind])[] = [
      [`at run (${home("Users", "zelda.q")}:3:1)`, "home-path"],
      [`file://${home("home", "zelda")}`, "home-path"],
      [`C:${home("Users", "Zelda", "\\")}`, "home-path"],
      [JSON.stringify(JSON.stringify({ cwd: `C:${home("Users", "Zelda", "\\")}` })), "home-path"],
      [home("Users", "zelda", "\\/"), "home-path"],
      [encodeURIComponent(home("Users", "zelda")), "home-path"],
      [home("Users", "agentzelda"), "home-path"],
      [`{"identity":"${identity("4711", "Zeldas-Laptop.local")}"}`, "machine-identity"],
      [`{"identity":"${identity("1", "0f3c9a7be21d")}"}`, "machine-identity"],
      [`{"data":"${base64(`{"cwd":"${home("Users", "zelda")}"}`)}"}`, "home-path"],
      [`{"data":"${base64(`{"data":"${base64(home("home", "zelda"))}"}`)}"}`, "home-path"],
      [`payload/${base64(identity("4711", "zeldas-laptop"))}`, "machine-identity"],
      [`{"data":"${base64(field(identity("4711", "zeldas-laptop")))}"}`, "machine-identity"],
      // A short host, after a length that is a control character, a line break, and a digit.
      [`{"data":"${base64(field(identity("4711", "zel")))}"}`, "machine-identity"],
      [`{"data":"${base64(field(identity("4711", "zelda")))}"}`, "machine-identity"],
      [`{"data":"${base64(field(identity("4".repeat(44), "zel")))}"}`, "machine-identity"],
      [home("Users", "zelda", "%2f"), "home-path"],
      // Around the path: a compiler's flag, a stack trace, a mounted disk; a Windows name with a space.
      [`-I${home("home", "zelda")}`, "home-path"],
      [`run@${home("Users", "zelda")}`, "home-path"],
      [`/mnt/c${home("Users", "zelda")}`, "home-path"],
      [`C:${home("USERS", "agent zelda", "\\")}`, "home-path"],
    ];
    for (const [text, kind] of cases) {
      expect(scanPrivate(`clean first line\n${text}\n`), text).toStrictEqual([{ line: 2, kind }]);
    }
  });

  // Why: tests need home folders and versions of packages; refusing those would get the check
  // switched off.
  it("stand-in home folders, placeholders, package versions and mail addresses pass", () => {
    const text = [
      "HOME=/home/sandbox, /home/agent/.config and /home/x.",
      "/Users/<name>/projects, /home/$USER",
      "pnpm@11.1.0, react-18@latest, actions/checkout@v7",
      `node:26@sha256:${"0f".repeat(32)}`,
      'import { user } from "./home/user.ts"; import "../src/home/page.ts"; import "@app/home/page"',
      "https://example.com/home/page",
      "C:\\Users\\agent\\notes and 'C:\\Users\\agent'",
      "49699333+helper@users.noreply.github.com",
      `{"identity":"worker","data":"${base64('{"cwd":"/home/sandbox"}')}"}`,
    ].join("\n");
    expect(scanPrivate(text)).toStrictEqual([]);
  });

  // Why: a recording can hold one very long line; it must neither crash the check nor hold
  // the lint job until its limit.
  it("long lines are read to the end, without a crash and in linear time", () => {
    const size = 400_000;
    const digits = "7".repeat(size);
    for (const line of [
      "\\".repeat(size),
      digits,
      `\0${digits}`,
      `/home/x${".".repeat(size)}!`,
      base64(`\0${digits}`),
    ]) {
      expect(scanPrivate(line)).toStrictEqual([]);
    }
    const long = `${" ".repeat(8 * 2 ** 20)}${home("Users", "zelda")}`;
    expect(scanPrivate(base64(long))).toStrictEqual([{ line: 1, kind: "home-path" }]);
  }, 60_000);

  // Why: CI runs the CLI over the checkout. It must fail on a tracked leak and name its
  // file and line, and skip untracked files, which are not public.
  it("the CLI fails on a tracked leak, naming file:line, and skips untracked files", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, "clean.md"), "nothing private\n");
      writeFileSync(join(dir, "leak.ts"), `// ok\n// the images (P04 ${SS}7)\n`);
      writeFileSync(join(dir, "draft.md"), id("SR", "02"));
      track("clean.md", "leak.ts");
      const run = check();
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^leak\.ts:2: design-doc: /m);
      expect(run.stdout).not.toMatch(/draft\.md|clean\.md/);
    });
  });

  // Why: a NUL byte must not hide a file from the check. Only a file .gitattributes marks
  // binary is skipped; any other file with a NUL fails, so a leak cannot ride in on one.
  it("the CLI fails on an unmarked file with a NUL byte and skips one marked binary", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, ".gitattributes"), "*.png binary\n");
      writeFileSync(join(dir, "logo.png"), Buffer.from("\0\x89PNG"));
      writeFileSync(join(dir, "notes.txt"), Buffer.from(`\0${id("SR", "01")}`));
      track(".gitattributes", "logo.png", "notes.txt");
      const run = check();
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^notes\.txt: binary: /m);
      expect(run.stdout).not.toMatch(/logo\.png/);
    });
  });

  // Why: CI logs are public, so the check itself must not print the name it found; and neither
  // a binary mark nor a link's target may hide one.
  it("the CLI fails on a private path in a binary file or a link, and names only file and kind", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, ".gitattributes"), "*.bin binary\n");
      writeFileSync(
        join(dir, "run.bin"),
        Buffer.from(`\0\x17${identity("4711", "zeldas-laptop")}\0${home("Users", "zelda")}`),
      );
      symlinkSync(home("home", "zelda"), join(dir, "link"));
      track(".gitattributes", "run.bin", "link");
      const run = check();
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^run\.bin:1: home-path$/m);
      expect(run.stdout).toMatch(/^run\.bin:1: machine-identity$/m);
      expect(run.stdout).toMatch(/^link:1: home-path$/m);
      expect(run.stdout).not.toMatch(/zelda|4711/);
    });
  });

  // Why: an older rule prints what it matched, and every rule prints the file's name; a private
  // name must not come out through either. A binary file's line break can be a string's length.
  it("the CLI withholds a private name that another rule matches or that a file's name holds", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, ".gitattributes"), "*.bin binary\n");
      writeFileSync(join(dir, `${identity("4711", "zeldas-laptop")}.txt`), id("SR", "02"));
      writeFileSync(join(dir, "a.txt"), home("Users", id("SR", "77")));
      writeFileSync(join(dir, "b.bin"), field(identity("4711", "zelda")));
      track(".");
      const run = check();
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^a\.txt:1: home-path$/m);
      expect(run.stdout).toMatch(/^a\.txt:1: review-id$/m);
      expect(run.stdout).toMatch(/^b\.bin:1: machine-identity$/m);
      expect(run.stdout).toMatch(/^\(tracked file 2\): machine-identity in the file's name$/m);
      expect(run.stdout).toMatch(/^\(tracked file 2\):1: review-id: /m);
      expect(run.stdout).not.toMatch(/zelda|4711|77/);
    });
  });

  // Why: a clean tree must pass, or the lint job fails on every PR.
  it("the CLI passes a clean tree", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, "clean.md"), "RFC 9457 \u00a73.1.3, ACH-51\n");
      track("clean.md");
      const run = check();
      expect(run.status, run.stdout).toBe(0);
    });
  });

  // Why: an agent runs the checks before its commit; a file it removed must not stop them, nor hide a leak behind it.
  it("the CLI goes on after a tracked file that is gone, and still finds a leak", () => {
    withRepo((dir, track, check) => {
      writeFileSync(join(dir, "gone.md"), "text\n");
      writeFileSync(join(dir, "kept.md"), `${id("SR", "02")}\n`);
      track("gone.md", "kept.md");
      rmSync(join(dir, "gone.md"));
      const run = check();
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^kept\.md:1: review-id: /m);
      expect(run.stdout).not.toMatch(/gone/);
    });
  });
});
