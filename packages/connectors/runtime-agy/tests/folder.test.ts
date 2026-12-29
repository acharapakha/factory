import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunFolder } from "@acharapakha/factory-connectors/runtime-agy";

describe("folder", () => {
  const makeFixture = () => mkdtempSync(join(tmpdir(), "run-"));
  let root: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    root = makeFixture();
    closeFixture = () => rmSync(root, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Only the run's private server settings may contain its bearer credential.
  it("the token file is private and the run folder cannot be reused", async () => {
    const path = join(root, "turn");
    const token = "x".repeat(48);
    const content = {
      token,
      rules: "rules",
      urls: { factory: "http://127.0.0.1:1", sandbox: "http://127.0.0.1:2" },
      tools: ["mcp__factory__report"],
    };
    const folder = await createRunFolder(path, content);
    if (!folder.tokenFile) expect.unreachable();
    expect(statSync(folder.tokenFile).mode & 0o777).toBe(0o600);
    const settings = JSON.parse(readFileSync(folder.tokenFile, "utf8"));
    expect(settings.mcpServers.factory.headers.Authorization).toBe(`Bearer ${token}`);
    expect(settings.mcpServers.sandbox).toBeUndefined();
    expect(settings.mcpServers.factory.enabledTools).toEqual(["report"]);
    await expect(createRunFolder(path, content)).rejects.toMatchObject({ reason: "run_folder_unusable" });
  });
});
