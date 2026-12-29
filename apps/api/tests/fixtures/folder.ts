import { onTestFinished } from "bun:test";
import { chmodSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function privateRoot() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-api-")));
  chmodSync(root, 0o700);
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
