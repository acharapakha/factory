import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { input, install, TOKEN } from "./fake.ts";

describe("folder", () => {
  const makeFixture = () => install();
  let fake: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    fake = makeFixture();
    closeFixture = () => fake.dispose();
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Only the run's private server settings may contain its bearer credential.
  it("the token file is private and the run folder cannot be reused", async () => {
    fake.set({ scenario: "hold" });
    const session = await fake.runtime.start(fake.spec);
    for await (const event of session.turn(input)) {
      expect(event.type).toBe("session.started");
      const tokenFile = join(fake.spec.runDir, "servers.json");
      expect(statSync(tokenFile).mode & 0o777).toBe(0o600);
      const settings = JSON.parse(readFileSync(tokenFile, "utf8"));
      expect(settings.mcpServers.factory.headers.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(readFileSync(join(fake.spec.runDir, "rules.txt"), "utf8")).toBe(fake.spec.prompt);
      break;
    }
    mkdirSync(fake.spec.runDir);
    const reopened = await fake.runtime.start(fake.spec);
    const events = [];
    for await (const event of reopened.turn(input)) events.push(event);
    expect(events.at(-1)).toMatchObject({ type: "error", detail: "run_folder_unusable" });
  });
});
