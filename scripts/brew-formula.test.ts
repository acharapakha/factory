import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, parse, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { readBuild, writeBuild } from "../deploy/local/build.ts";
import { invocation } from "../deploy/local/installed.ts";
import { brewFormula, rubyString, runBrewFormula } from "./brew-formula.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempFolder(): string {
  const root = mkdtempSync(join(tmpdir(), "brew-formula-"));
  roots.push(root);
  return root;
}

describe("brewFormula", () => {
  it("renders the expected Homebrew formula with checksum and command paths", async () => {
    const root = tempFolder();
    const archive = join(root, "factory-1.2.3-darwin-arm64.tar.gz");
    writeFileSync(archive, "abc");
    const address = "https://github.com/acharapakha/factory/releases/download/v1.2.3/factory-1.2.3-darwin-arm64.tar.gz";

    let stdout = "";
    const errors: string[] = [];
    const code = await runBrewFormula(
      [archive, address],
      (text) => {
        stdout += text;
      },
      (text) => {
        errors.push(text);
      },
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(stdout).toBe(`class Factory < Formula
  desc "Self-hosted software development factory"
  homepage "https://github.com/acharapakha/factory"
  url "https://github.com/acharapakha/factory/releases/download/v1.2.3/factory-1.2.3-darwin-arm64.tar.gz"
  version "1.2.3"
  sha256 "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  license "PolyForm-Noncommercial-1.0.0"

  depends_on arch: :arm64
  depends_on :macos
  depends_on "node"

  skip_clean "libexec"

  def install
    (libexec/"release").install Dir.children(".") - [".brew_home"]
    env = { PATH: "#{Formula["node"].opt_bin}:$PATH" }
    (bin/"factory").write_env_script libexec/"release/deploy/local/installed.ts", env
    (bin/"factory-mcp").write_env_script libexec/"release/apps/cli/src/mcp.ts", env
  end

  test do
    check = 'import { pathToFileURL } from "node:url"; ' \\
            "const { readBuild } = await import(pathToFileURL(process.argv[1]).href); " \\
            "if (!(await readBuild({}, undefined, async () => undefined))?.build) process.exit(1);"
    system Formula["node"].opt_bin/"node", "--input-type=module", "-e", check,
           libexec/"release/deploy/local/build.ts"
    assert_match "Local launcher commands:", shell_output("#{bin}/factory help")
    pipe_output("#{bin}/factory-mcp", "", 0)
  end
end
`);
  });

  it("supports a local file:// archive address with prerelease version tags", async () => {
    const root = tempFolder();
    const folder = join(root, "local's $stage");
    mkdirSync(folder);
    const archive = join(folder, "factory-0.2.0-rc.1+build.4-darwin-arm64.tar.gz");
    writeFileSync(archive, "abc");
    const address = pathToFileURL(archive).href;

    const formula = await brewFormula(archive, address);
    expect(formula).toContain(`  url "${address}"\n`);
    expect(formula).toContain('  version "0.2.0-rc.1+build.4"\n');
    expect(formula).toContain('  sha256 "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"\n');
  });

  it.each([
    "other-1.2.3-darwin-arm64.tar.gz",
    "factory-1.2.3-linux-arm64.tar.gz",
    "factory-1.2.3-linux-x64.tar.gz",
    "factory-1.2.3-darwin-x64.tar.gz",
    "factory-1.2.3.tar.gz",
    "factory-1.2.3-darwin-arm64.tgz",
    "factory-1.2.3-darwin-arm64.tar.gz.sha256",
    "factory--darwin-arm64.tar.gz",
    "factory-.1.0-darwin-arm64.tar.gz",
    "factory-1..2-darwin-arm64.tar.gz",
    "factory-1.2.3--darwin-arm64.tar.gz",
    'factory-1.2.3"#{system("id")}-darwin-arm64.tar.gz',
    "factory-1.2.3'bad-darwin-arm64.tar.gz",
  ])("refuses invalid archive name %s", async (name) => {
    const root = tempFolder();
    const archive = join(root, name);
    writeFileSync(archive, "abc");
    await expect(brewFormula(archive, "https://example.com/factory-1.2.3-darwin-arm64.tar.gz")).rejects.toThrow(
      /archive name/i,
    );
  });

  it("refuses a missing archive or a directory named like an archive", async () => {
    const root = tempFolder();
    const missing = join(root, "factory-1.2.3-darwin-arm64.tar.gz");
    await expect(brewFormula(missing, "https://example.com/factory-1.2.3-darwin-arm64.tar.gz")).rejects.toThrow();

    const folder = join(root, "dir", "factory-1.2.3-darwin-arm64.tar.gz");
    mkdirSync(folder, { recursive: true });
    await expect(brewFormula(folder, "https://example.com/factory-1.2.3-darwin-arm64.tar.gz")).rejects.toThrow(
      /regular file/i,
    );
  });

  it.each([
    "",
    "not-a-url",
    "/tmp/factory-1.2.3-darwin-arm64.tar.gz",
    "http://example.com/factory-1.2.3-darwin-arm64.tar.gz",
    "ftp://example.com/factory-1.2.3-darwin-arm64.tar.gz",
    "javascript:alert(1)",
    "https:/example.com/factory-1.2.3-darwin-arm64.tar.gz",
    "file:/tmp/factory-1.2.3-darwin-arm64.tar.gz",
    "file://remotehost/tmp/factory-1.2.3-darwin-arm64.tar.gz",
    "file:///tmp/factory-1.2.3-darwin-arm64.tar.gz?query=1",
    "file:///tmp/bad%00path/factory-1.2.3-darwin-arm64.tar.gz",
    "file:///tmp/bad%2fpath/factory-1.2.3-darwin-arm64.tar.gz",
    "file:///tmp/",
    "https://example.com",
    "https://example.com/",
    "https://example.com/releases/",
    "https://-bad/factory-1.2.3-darwin-arm64.tar.gz",
    "https://user:secret@example.com/factory-1.2.3-darwin-arm64.tar.gz",
    "https://example.com/factory-1.2.3-darwin-arm64.tar.gz#fragment",
    'https://example.com/factory-#{system("id")}.tar.gz',
    'https://example.com/factory-1.2.3-darwin-arm64.tar.gz";system("id")',
    "https://example.com/factory-1.2.3-darwin-arm64.tar.gz?q=\\",
    'https://example.com/factory-1.2.3-darwin-arm64.tar.gz\nsystem("id")',
    "https://example.com/factory 1.2.3.tar.gz",
  ])("refuses invalid archive address %s", async (address) => {
    const root = tempFolder();
    const archive = join(root, "factory-1.2.3-darwin-arm64.tar.gz");
    writeFileSync(archive, "abc");

    let stdout = "";
    const errors: string[] = [];
    const code = await runBrewFormula(
      [archive, address],
      (text) => {
        stdout += text;
      },
      (text) => {
        errors.push(text);
      },
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(errors).toHaveLength(1);
  });

  it("preserves the release manifest across Homebrew metafile and cleaner passes", async () => {
    const root = tempFolder();
    const archive = join(root, "factory-1.2.3-darwin-arm64.tar.gz");
    writeFileSync(archive, "abc");
    const formula = await brewFormula(archive, pathToFileURL(archive).href);

    const commit = "a".repeat(40);
    const buildpath = join(root, "buildpath");
    const prefix = join(root, "prefix");
    const put = (path: string, text: string, mode = 0o644) => {
      const file = join(buildpath, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text, { mode });
      chmodSync(file, mode);
    };
    put("LICENSE", "PolyForm-Noncommercial-1.0.0\n");
    put("README.md", "# Factory\n");
    put(".gitattributes", "* text=auto\n");
    put("deploy/local/postgres/bootstrap.sh", "#!/bin/sh\nexit 0\n", 0o644);
    put("deploy/local/factory.ts", "export {};\n");
    put("deploy/local/build.ts", "export {};\n");
    put("deploy/local/installed.ts", "#!/usr/bin/env node\n", 0o755);
    put("apps/cli/src/main.ts", "#!/usr/bin/env node\n", 0o755);
    put("apps/cli/src/mcp.ts", "#!/usr/bin/env node\n", 0o755);
    put("node_modules/.pnpm/lock.yaml", "lockfileVersion: '9.0'\n");
    writeBuild(buildpath, commit);
    mkdirSync(join(buildpath, ".brew_home"));

    const installMatch = /(?:\(libexec\/"([^"]+)"\)|libexec)\.install Dir\.children\("\."\) - \[".brew_home"\]/.exec(
      formula,
    );
    expect(installMatch).not.toBeNull();
    const libexec = join(prefix, "libexec");
    const releaseRoot = installMatch?.[1] ? join(libexec, installMatch[1]) : libexec;
    mkdirSync(releaseRoot, { recursive: true });
    for (const name of readdirSync(buildpath)) {
      if (name !== ".brew_home") renameSync(join(buildpath, name), join(releaseRoot, name));
    }

    // Homebrew's build.rb runs install_metafiles on buildpath and top-level libexec after install.
    const metafiles = new Set(["readme", "license", "copying", "authors", "changelog", "history", "news", "notice"]);
    for (const folder of [buildpath, libexec]) {
      if (!existsSync(folder)) continue;
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (!entry.isFile() || !metafiles.has(parse(entry.name).name.toLowerCase())) continue;
        const source = join(folder, entry.name);
        chmodSync(source, 0o644);
        renameSync(source, join(prefix, entry.name));
      }
    }

    // Homebrew's Cleaner prunes skip_clean paths, removes empty directories, and normalizes file modes.
    const skipClean = new Set([...formula.matchAll(/^\s*skip_clean "([^"]+)"$/gm)].map((match) => match[1]));
    const clean = (path: string) => {
      const rel = relative(prefix, path).replaceAll("\\", "/");
      if (skipClean.has(rel)) return;
      const info = lstatSync(path);
      if (info.isSymbolicLink()) return;
      if (info.isDirectory()) {
        for (const child of readdirSync(path)) clean(join(path, child));
        if (path !== prefix && readdirSync(path).length === 0) rmdirSync(path);
      } else if (info.isFile()) {
        const shebang = /^#!\s*\S+/.test(readFileSync(path, "utf8"));
        chmodSync(path, shebang || basename(dirname(path)) === "bin" ? 0o555 : 0o444);
      }
    };
    clean(prefix);

    expect(await readBuild({}, releaseRoot, async () => undefined)).toEqual({ commit, build: commit.slice(0, 12) });

    const factoryEntry = /\(bin\/"factory"\)\.write_env_script libexec\/"([^"]+)"/.exec(formula)?.[1];
    const mcpEntry = /\(bin\/"factory-mcp"\)\.write_env_script libexec\/"([^"]+)"/.exec(formula)?.[1];
    const checkEntry = /system Formula\["node"\]\.opt_bin\/"node",[^\n]+\n\s+libexec\/"([^"]+)"/.exec(formula)?.[1];
    expect(factoryEntry).toBeDefined();
    expect(mcpEntry).toBeDefined();
    expect(checkEntry).toBeDefined();
    expect(invocation(["up"], join(libexec, factoryEntry ?? "")).program).toBe(
      realpathSync(join(releaseRoot, "deploy/local/factory.ts")),
    );
    expect(existsSync(join(libexec, mcpEntry ?? ""))).toBe(true);
    expect(realpathSync(join(dirname(join(libexec, checkEntry ?? "")), "../.."))).toBe(realpathSync(releaseRoot));
  });

  it("quotes Ruby string literals and reports usage errors", async () => {
    expect(rubyString('a\\b"c#{d}#@e#$f#plain\n')).toBe('"a\\\\b\\"c\\#{d}\\#@e\\#$f#plain\\u{a}"');

    let stdout = "";
    const errors: string[] = [];
    const code = await runBrewFormula(
      ["only-one"],
      (text) => {
        stdout += text;
      },
      (text) => {
        errors.push(text);
      },
    );
    expect(code).toBe(2);
    expect(stdout).toBe("");
    expect(errors).toEqual(["Usage: node scripts/brew-formula.ts <archive> <address>"]);
  });
});
