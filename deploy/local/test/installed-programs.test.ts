import { expect, onTestFinished, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInstalled } from "../installed.ts";

function installation() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const local = join(root, "checkout", "deploy", "local");
  const cli = join(root, "checkout", "apps", "cli", "src");
  const link = join(root, "factory");
  mkdirSync(local, { recursive: true });
  copyFileSync(join(import.meta.dirname, "../installed.ts"), join(local, "installed.ts"));
  symlinkSync(join("checkout", "deploy", "local", "installed.ts"), link);

  return { cli, link };
}

test("the installed link preserves signal termination", () => {
  const { cli, link } = installation();
  const result = runInstalled(
    [process.execPath, link, "signal-test"],
    (file, argv) => {
      expect(file).toBe(process.execPath);
      expect(argv).toStrictEqual([process.execPath, join(cli, "main.ts"), "signal-test"]);
      return { signal: "SIGTERM" };
    },
    () => expect.unreachable("signal-test must not print launcher help"),
  );
  expect(result.signal).toBe("SIGTERM");
});
