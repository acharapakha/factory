import { afterEach, describe, expect, it } from "bun:test";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./terminal-fixture.ts";

describe("suggestions", () => {
  afterEach(closeCliFixtures);

  it("the terminal lists and answers retro suggestions", async () => {
    const { run } = await setup("suggestions");
    const list = await run("suggestions");
    expect(list.status, list.stderr).toBe(0);
    expect(list.stdout).toMatch(/item-1\.1.*open/);
    expect(list.stdout).toMatch(/agent.*untrusted/);
    expect(list.stdout).toMatch(/"Shorten checks"/);
    expect(list.stdout).toMatch(/skill.*"checks"/);
    expect(list.stdout).toMatch(/"First line\\nLast line"/);

    const ownAccepted = await run("suggestions", "accept", "item-1.1");
    expect(ownAccepted.status, ownAccepted.stderr).toBe(0);
    expect(ownAccepted.stdout).toMatch(/Saved in your own layer; it takes effect on the next run\./);

    const declined = await run("suggestions", "decline", "item-1.2");
    expect(declined.status, declined.stderr).toBe(0);

    const plainFactory = await run("suggestions", "accept", "item-1.3");
    expect(plainFactory.status, plainFactory.stderr).toBe(0);
    expect(plainFactory.stdout).toMatch(/Your own agent may build this now\./);

    const repeated = await run("suggestions", "decline", "item-1.1");
    expect(repeated.status).not.toBe(0);
    expect(repeated.stderr).toMatch(/stale_revision/);
    expect((await run("suggestions")).stdout.trim()).toBe("No suggestions.");

    const all = await run("suggestions", "--all");
    expect(all.stdout).toMatch(new RegExp(`item-1\\.1.*done[\\s\\S]*own undo ${"c".repeat(40)}`));
    expect(all.stdout).toMatch(/item-1\.2.*declined/);
    expect(all.stdout).toMatch(/item-1\.3.*accepted[\s\S]*Your own agent may build this now\./);
  });

  it("a refused own suggestion shows the own layer sentence and stays open", async () => {
    const { run } = await setup("suggestions-refused");
    const refused = await run("suggestions", "accept", "item-1.1");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(
      /Own instruction "wrong" must be one of all, lead, validator, researcher, implement, review, investigate\./,
    );
    const list = await run("suggestions");
    expect(list.status, list.stderr).toBe(0);
    expect(list.stdout).toMatch(/item-1\.1.*open/);
  });

  it("the terminal says when there are no suggestions", async () => {
    const { run } = await setup("no-suggestions");
    const list = await run("suggestions", "--all");
    expect(list.status, list.stderr).toBe(0);
    expect(list.stdout.trim()).toBe("No suggestions.");
  });

  it("the terminal shows work states, item IDs, both measurement windows, and the own undo command", async () => {
    const { run } = await setup("suggestion-work");
    const list = await run("suggestions", "--all");
    expect(list.status, list.stderr).toBe(0);
    expect(list.stdout).toMatch(/retro-1\.1.*accepted/);
    expect(list.stdout).toMatch(/retro-2\.1.*working[\s\S]*Work item: change-in-flight/);
    expect(list.stdout).toMatch(/retro-3\.1.*failed[\s\S]*Work item: change-failed/);
    expect(list.stdout).toMatch(/retro-4\.1.*done[\s\S]*Work item: change-delivered\n {2}returns: 9 before, 3 after/);
    expect(list.stdout).toMatch(/retro-5\.1.*done[\s\S]*checks: not measured before, 0 after/);
    expect(list.stdout).toMatch(
      new RegExp(
        `retro-6\\.1.*done[\\s\\S]*checks: 4 before, 1 after\\. Take it back with: .*own undo ${"c".repeat(40)}`,
      ),
    );
  });
});
