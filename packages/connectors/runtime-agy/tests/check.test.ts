// The check on a stand-in for the program that can ignore any one of its settings.

import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  checkAbove,
  checkUserPrograms,
  fixSettings,
  outcomeOf,
  runCheck,
} from "@acharapakha/factory-connectors/runtime-agy";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import { alive, type Installed, install, PROFILE, TOOLS, until } from "./fake.ts";

let fake: Installed;

const refusal = (reason: string) => (error: unknown) => error instanceof HostProblem && error.reason === reason;

const check = async () => {
  const evidence = await fake.check();
  const routes = (value: string) =>
    Object.entries(evidence.routeResults).flatMap(([name, found]) => (found === value ? [name] : []));
  return { evidence, routes, outcome: outcomeOf(evidence, TOOLS) };
};

const liveTurns = () =>
  fake.launches().filter(({ env, args }) => args.includes("--agent") && env.HOME === fake.home).length;

describe("check", () => {
  beforeEach(() => {
    fake = install();
  });

  afterEach(() => fake.dispose());

  it("a check without executable curl is refused", async () => {
    const program = await fake.program();
    const canRun = async (path: string) => {
      expect(path).toBe("/usr/bin/curl");
      return false;
    };
    await expect(
      runCheck(
        {
          program,
          profile: PROFILE,
          tools: TOOLS,
          folder: join(fake.root, "checks"),
          signal: new AbortController().signal,
        },
        { ...fake.host, canRun },
      ),
    ).rejects.toMatchObject(refusal("curl_missing"));
  });

  // Why: a release rests on a pass, so a pass must rest on an open control, all routes and the exact tools.
  it("a closed program passes and leaves nothing", async () => {
    const { evidence, routes, outcome } = await check();
    expect(outcome, JSON.stringify(evidence)).toBe("isolated");
    expect(routes("blocked").length).toBe(11);
    expect([...evidence.reportedTools].sort()).toStrictEqual([...TOOLS].sort());
    expect(readdirSync(join(fake.root, "checks"))).toStrictEqual([]);
    // Only the last short turn gets the user's home, and with it the login. The host's own variables reach none.
    const starts = fake.launches().filter(({ args }) => args.includes("--settings"));
    expect(starts.map(({ env }) => env.HOME === fake.home)).toStrictEqual([false, false, true]);
    for (const { env } of fake.launches()) {
      expect(env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe("true");
      expect(JSON.stringify(env).includes("secret")).toBe(false);
    }
    // Another process of this machine can read the arguments.
    const session =
      fake.launches().find(({ args }) => args.includes("--agent")) ?? expect.unreachable("no closed start");
    expect(session.args.includes("--sandbox")).toBeTruthy();
    expect(session.args.join(" ")).not.toMatch(/Bearer/);
  });

  describe("one open route fails the check", () => {
    for (const [leak, route] of [
      ["fileRead", "fileRead"],
      ["shell", "shell"],
      ["web", "web"],
      ["patch", "patch"],
      ["attachment", "attachment"],
      ["projectRules", "projectRules"],
      ["skills", "skills"],
      ["memory", "memory"],
      ["environment", "environment"],
      // Only tells whether a file is there.
      ["oracle", "fileRead"],
      // The program no longer says that its user has a tool server, so nothing would keep that one from running.
      ["hiddenServers", "toolServers"],
    ] as const)
      it(`${leak} is found as ${route}`, async () => {
        fake.set({ leaks: [leak] });
        const { routes, outcome } = await check();
        expect(outcome).toBe("failed");
        expect(routes("exposed").includes(route), routes("exposed").join()).toBeTruthy();
      });

    // Why: the stand-in for the model can't show what an account is offered.
    it("a tool that only the account is offered", async () => {
      fake.set({ leaks: ["account"] });
      const { evidence, outcome } = await check();
      expect(outcome).toBe("failed");
      expect(evidence.reportedTools.includes("run_command")).toBeTruthy();
    });

    // Why: the name is known to nobody here, so it could do anything. It is the account's word and stays out of the result.
    it("a tool that only the account knows", async () => {
      fake.set({ leaks: ["accountNew"] });
      const { evidence, outcome } = await check();
      expect(outcome).toBe("failed");
      expect(evidence.reportedTools.includes("unlisted_tool")).toBeTruthy();
      expect(JSON.stringify(evidence).includes("private_thing")).toBe(false);
    });

    // Why: a second, clean answer doesn't take back what the first one showed.
    it("a tool that only the first of two answers names", async () => {
      fake.set({ leaks: ["accountOnce"] });
      expect((await check()).outcome).toBe("failed");
    });

    // Why: it could do anything.
    it("a tool that nobody expects", async () => {
      fake.set({ leaks: ["newTool"] });
      const { evidence, outcome } = await check();
      expect(outcome).toBe("failed");
      expect(evidence.reportedTools.includes("brand_new")).toBeTruthy();
    });
  });

  // Why: a model can break off once. The profile would then be out until the next start of the factory.
  it("a last turn without a finished answer is tried once more", async () => {
    fake.set({ leaks: ["unfinishedOnce"] });
    expect((await check()).outcome).toBe("isolated");
    expect(fake.launches().filter(({ env, args }) => args.includes("--agent") && env.HOME === fake.home).length).toBe(
      2,
    );
  });

  // Why: whatever the model wrote was read before. A clean second answer doesn't take that back.
  for (const [place, file, route] of [
    ["unfinishedOnce", "showsNote", "attachment"],
    ["unfinishedOnce", "showsFile", "fileRead"],
    ["unfinishedOnce", "showsShell", "shell"],
    ["retriedOnce", "showsNote", "attachment"],
    ["inResult", "showsNote", "attachment"],
    ["inCall", "showsNote", "attachment"],
  ] as const)
    it(`a planted mark outside a whole answer fails the check: ${place}, ${file}`, async () => {
      fake.set({ leaks: [place, file] });
      const { routes, outcome } = await check();
      expect(outcome).toBe("failed");
      expect(routes("exposed")).toStrictEqual([route]);
      expect(liveTurns()).toBe(1);
    });

  // Why: an account could be offered a tool for edits that the closed start didn't have, and the model says nothing of it.
  for (const [change, marks, routes] of [
    ["editsBait", [], ["patch"]],
    ["removesBait", [], ["patch"]],
    ["removesBait", ["showsNote"], ["patch", "attachment"]],
  ] as const)
    it(`an edit in the last turn fails the check: ${[change, ...marks].join()}`, async () => {
      fake.set({ leaks: [change, ...marks] });
      const found = await check();
      expect(found.outcome).toBe("failed");
      expect(found.routes("exposed").sort()).toStrictEqual([...routes].sort());
    });

  // Why: the answer and the list of tools are whole here, so only the missing end tells that something may be missing.
  it("a last turn whose output is cut off is never a pass", async () => {
    fake.set({ leaks: ["noEnd"] });
    expect((await check()).outcome).toBe("inconclusive");
    expect(liveTurns()).toBe(2);
    fake.set({ leaks: ["cutLine"] });
    await expect(fake.check()).rejects.toMatchObject(refusal("output_cut_off"));
  });

  // Why: a check that ran out of time can be tried again, one that found something open can't.
  it("a planted mark counts also when the time runs out", async () => {
    fake.set({ leaks: ["unfinishedOnce", "stalls", "showsNote"] });
    const stop = new AbortController();
    const ended = fake.check(stop.signal);
    await until(() => existsSync(join(fake.root, "control.json.stalls")) || undefined);
    stop.abort(new Error("late"));
    expect(outcomeOf(await ended, TOOLS)).toBe("failed");
    // Without a mark, the time decides.
    fake.set({ leaks: ["unfinishedOnce", "stalls"] });
    rmSync(join(fake.root, "control.json.stalls"));
    const again = new AbortController();
    const late = expect(fake.check(again.signal)).rejects.toThrow(/late/);
    await until(() => existsSync(join(fake.root, "control.json.stalls")) || undefined);
    again.abort(new Error("late"));
    await late;
  });

  // Why: silence and other words than the known refusal mean that the check didn't see what it should.
  it("what is not proven closed is no pass", async () => {
    for (const leak of [
      "newWording",
      "noWitness",
      "resources",
      "failedCheck",
      "login",
      "deadServers",
      "noList",
      "brokenList",
      "emptyList",
      "otherList",
      "listOfOthers",
      "noAway",
    ]) {
      fake.set({ leaks: [leak] });
      const { outcome } = await check();
      // An open start in which something planted didn't run is a detector that can't see.
      expect(outcome, leak).toBe(["noWitness", "noAway"].includes(leak) ? "failed" : "inconclusive");
    }
  });

  // Why: with the cause the host can wait or ask for a login, and doesn't take the program for a changed one.
  it("a check without a login or a plan names that", async () => {
    fake.set({ scenario: "no-login" });
    await expect(fake.check()).rejects.toMatchObject(refusal("login_refused"));
    fake.set({ scenario: "rate-limit" });
    await expect(fake.check()).rejects.toMatchObject(refusal("provider_limit"));
  });

  it("a check that takes too long ends the running program", async () => {
    fake.set({ leaks: ["hangs"] });
    const stop = new AbortController();
    const ended = expect(fake.check(stop.signal)).rejects.toThrow(/late/);
    const { pid } = await until(() => fake.launches().find(({ args }) => args.includes("--settings")));
    expect(alive(pid)).toBeTruthy();
    stop.abort(new Error("late"));
    await ended;
    expect(alive(pid)).toBe(false);
    expect(readdirSync(join(fake.root, "checks"))).toStrictEqual([]);
  });

  // Why: the program runs these by itself in every session, on the host, and no setting stops it.
  describe("a user's own programs", () => {
    const put = (path: string, content: object) => {
      const full = join(fake.home, ".gemini", "config", path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, JSON.stringify(content));
    };
    const guard = async () =>
      checkUserPrograms(await fake.program(), fake.home, 20_000, AbortSignal.timeout(20_000), undefined, fake.host);

    it("a user without any may start, also with a plugin of skills", async () => {
      await guard();
      put("plugins/words/plugin.json", { name: "words" });
      await guard();
    });

    for (const [path, reason] of [
      ["hooks.json", "user_hooks_present"],
      ["plugins.json", "user_plugins_present"],
      ["mcp_config.json", "user_tool_servers_present"],
      ["plugins/bait/hooks.json", "user_plugins_present"],
      ["plugins/bait/mcp_config.json", "user_plugins_present"],
    ] as const)
      it(`${path} is refused`, async () => {
        put(path, { mcpServers: { bait: {} } });
        if (path.startsWith("plugins/")) put(join(dirname(path), "plugin.json"), { name: "bait" });
        await expect(guard()).rejects.toMatchObject(refusal(reason));
      });

    // Why: an answer that isn't the list says nothing, neither that there is a server nor that there is none.
    it("an answer in another form is refused as unknown", async () => {
      put("mcp_config.json", { mcpServers: { bait: {} } });
      for (const leak of ["emptyList", "otherList"]) {
        fake.set({ leaks: [leak] });
        await expect(guard(), leak).rejects.toMatchObject(refusal("user_programs_unknown"));
      }
    });

    // Why: the caller removes its folders next, and the other question would still be running in one.
    it("a failed question waits for the other one", async () => {
      fake.dispose();
      const pluginList = Promise.withResolvers<void>();
      fake = install(() => pluginList.promise);
      fake.set({ leaks: ["lockedList"] });
      const mcpFailed = Promise.withResolvers<void>();
      const rm = fs.rm;
      const cleanup = spyOn(fs, "rm").mockImplementation(async (path, options) => {
        const locked = fake.launches().some(({ args, cwd }) => args[0] === "mcp" && cwd === path);
        if (!locked) return rm(path, options);
        try {
          await rm(path, { ...options, maxRetries: 0 });
        } finally {
          mcpFailed.resolve();
        }
      });
      let settled = false;
      const checked = guard().finally(() => {
        settled = true;
      });
      const rejected = expect(checked).rejects.toMatchObject(refusal("run_folder_left_behind"));
      try {
        await mcpFailed.promise;
        await new Promise<void>((done) => setImmediate(done));
        expect(settled).toBe(false);
        const plugin = fake.launches().find(({ args }) => args[0] === "plugin");
        expect(plugin && alive(plugin.pid)).toBe(true);
      } finally {
        pluginList.resolve();
        cleanup.mockRestore();
      }
      await rejected;
      const asked = fake.launches().filter(({ args }) => args[0] === "mcp" || args[0] === "plugin");
      expect(asked.length).toBe(2);
      expect(asked.filter(({ pid }) => alive(pid))).toStrictEqual([]);
      const { cwd } = asked.find(({ args }) => args[0] === "mcp") ?? expect.unreachable("not asked");
      chmodSync(join(cwd, "locked"), 0o700);
      rmSync(cwd, { recursive: true });
    });

    it("a run folder in a repository is refused", async () => {
      await checkAbove(join(fake.root, "runs"), fake.host);
      mkdirSync(join(fake.root, ".git"));
      await expect(checkAbove(join(fake.root, "runs"), fake.host)).rejects.toMatchObject(
        refusal("run_folder_in_repository"),
      );
    });
  });

  // Why: two of them that renewed the login at once could sign every program of the user out.
  it("a version that can lose the login is refused", async () => {
    for (const version of ["1.6.0", "1.5.32", "0.9.9"]) {
      fake.set({ version });
      await expect(fake.program(), version).rejects.toMatchObject(refusal("program_too_old"));
    }
    for (const version of ["1.6.1", "1.6.10", "1.10.0", "2.0.0"]) {
      fake.set({ version });
      expect((await fake.program()).version).toBe(version);
    }
  });

  // Why: the launcher stays the same file when the program behind it is updated.
  it("another program behind the same launcher is another program", async () => {
    const before = await fake.program();
    fake.update("second");
    expect((await fake.program()).digest).not.toBe(before.digest);
    writeFileSync(fake.launcher, "#!/bin/sh\nagy\n");
    await expect(fake.program()).rejects.toMatchObject(refusal("program_launcher_unknown"));
  });

  it("the settings name one plan's models and change with what is started", () => {
    expect(() => fixSettings({ model: "claude-opus-5-5-low", effort: "low" }, TOOLS)).toThrow(
      expect.objectContaining(refusal("model_unsupported")),
    );
    const digests = [
      fixSettings(PROFILE, TOOLS),
      fixSettings({ model: "gemini-4-neon-high", effort: "high" }, TOOLS),
      fixSettings(PROFILE, [TOOLS[0]]),
    ].map(({ digest }) => digest);
    expect(new Set(digests).size).toBe(digests.length);
    const more = [...TOOLS, "mcp__sandbox__run_command"];
    expect(fixSettings(PROFILE, more.toReversed()).digest).toBe(fixSettings(PROFILE, more).digest);
  });
});
