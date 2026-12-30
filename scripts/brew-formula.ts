import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ARCHIVE_NAME = /^factory-([0-9A-Za-z]+(?:[.+-][0-9A-Za-z]+)*)-darwin-arm64\.tar\.gz$/;
const HOST_NAME =
  /^(?:\[[0-9A-Fa-f:]+\]|[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*)$/;

/** Format a value as a double-quoted Ruby string literal without active interpolation. */
export function rubyString(value: string): string {
  let escaped = "";
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i] ?? "";
    const code = char.charCodeAt(0);
    if (char === "\\" || char === '"') escaped += `\\${char}`;
    else if (char === "#" && "{@$".includes(value[i + 1] ?? "")) escaped += "\\#";
    else if (code < 0x20 || code === 0x7f) escaped += `\\u{${code.toString(16)}}`;
    else escaped += char;
  }
  return `"${escaped}"`;
}

function parseArchiveVersion(archive: string): string {
  const version = archive.includes("\0") ? undefined : ARCHIVE_NAME.exec(archive.split(/[\\/]/).at(-1) ?? "")?.[1];
  if (!version) throw new Error("Invalid archive name: expected factory-<version>-darwin-arm64.tar.gz.");
  return version;
}

function parseAddress(address: string): string {
  if (!/^(?:https:\/\/[^/]|file:\/\/\/)[\x21-\x7e]+$/.test(address) || /["#<>\\^`{|}]|%00/i.test(address)) {
    throw new Error("Invalid archive address: expected an https:// or local file:// URL.");
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("Invalid archive address.");
  }
  if (url.username || url.password) throw new Error("The archive address must not include credentials.");
  if (url.protocol === "file:") {
    if (url.hostname || url.search || fileURLToPath(url).endsWith("/")) {
      throw new Error("Invalid file:// archive address.");
    }
  } else if (!HOST_NAME.test(url.hostname) || !url.pathname || url.pathname.endsWith("/")) {
    throw new Error("Invalid https:// archive address.");
  }
  return url.href;
}

async function sha256File(archive: string): Promise<string> {
  if (!statSync(archive, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("The archive must be an existing regular file.");
  }
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(archive)) digest.update(chunk);
  return digest.digest("hex");
}

/** Render a Homebrew formula for an Apple Silicon release archive. */
export async function brewFormula(archive: string, address: string): Promise<string> {
  const version = parseArchiveVersion(archive);
  const url = parseAddress(address);
  const sha256 = await sha256File(archive);
  return `class Factory < Formula
  desc "Self-hosted software development factory"
  homepage "https://github.com/acharapakha/factory"
  url ${rubyString(url)}
  version ${rubyString(version)}
  sha256 ${rubyString(sha256)}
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
`;
}

export async function runBrewFormula(
  args: readonly string[],
  write: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
  error: (text: string) => void = console.error,
): Promise<number> {
  const [archive, address, ...extra] = args;
  if (archive === undefined || address === undefined || extra.length > 0) {
    error("Usage: node scripts/brew-formula.ts <archive> <address>");
    return 2;
  }
  try {
    write(await brewFormula(archive, address));
    return 0;
  } catch (cause) {
    error(cause instanceof Error ? cause.message : String(cause));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runBrewFormula(process.argv.slice(2));
}
