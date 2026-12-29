import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInstalled } from "../installed.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function installation() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const local = join(root, "checkout", "deploy", "local");
  const cli = join(root, "checkout", "apps", "cli", "src");
  const link = join(root, "factory");
  mkdirSync(local, { recursive: true });
  copyFileSync(join(import.meta.dirname, "../installed.ts"), join(local, "installed.ts"));
  symlinkSync(join("checkout", "deploy", "local", "installed.ts"), link);

  return { cli, link };
}

describe("installed programs", () => {
  it("the installed link preserves signal termination", () => {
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
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
