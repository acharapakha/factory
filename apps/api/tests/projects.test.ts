import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MergeRule } from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { findProject } from "../src/bindings/project-find.ts";
import { ownerLogin } from "../src/bindings/project-operator.ts";
import { requestKey, requestPaths, store } from "../src/bindings/project-requests.ts";
import { main } from "../src/bindings/start.ts";
import { closeFixtures, fixtureCleanups } from "./fixtures/folder.ts";
import { shortReads } from "./stand-ins/project-file.ts";
import { standInSetup } from "./stand-ins/setup.ts";

const manifest = fileURLToPath(new URL("../package.json", import.meta.url));

async function invoke(args: string[], env: Record<string, string>) {
  let stdout = "";
  let stderr = "";
  const status = await main(args, env, {
    out: (text) => {
      stdout += text;
    },
    err: (text) => {
      stderr += text;
    },
    onSignal: () => {
      throw new Error("Unexpected service start");
    },
  });
  return { status, stdout, stderr };
}

async function command(args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = await invoke(["project", ...args], env);
  expect(status).toBe(1);
  expect(stdout).toBe("");
  return stderr.trim();
}

/** A login folder with one login, and the token of that login. */
async function loggedIn() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project-login-")));
  fixtureCleanups.push(() => rmSync(root, { recursive: true }));
  const env = { FACTORY_LOGIN_ROOT: root };
  const login = async (...args: string[]) => {
    const result = await invoke(["login", ...args], env);
    expect(result.status).toBe(0);
    return result.stdout.trim();
  };
  return { root, env, login, token: await login("create", "laptop") };
}

/** The shipped example, filled in, with its lines for a model of the owner's choice. */
const example = () =>
  readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");

// Why: the offline check must explain what to fix before setup reaches the host.
const review = example().replace("ticket_without_validation", "ticket_with_review");
const line = review.split("\n").length + 1;
const second = `${review}
profiles:
  second: { provider: codex, model: test, effort: high, modelClass: review }`;
const bound = second.replace(
  "profiles:",
  '  "project.bindings.{role}": { lead: { chain: [main] }, validator: { chain: [second] } }\nprofiles:',
);
const withAgy = bound.replace("codex, model: test", "agy, model: gemini-test");
const invalid = /model or its effort isn't valid/;

/** What `project setup` says after "is active" about a branch for which GitHub gives this answer. */
async function setupSays() {
  const { root, env, token } = await loggedIn();
  mkdirSync(join(root, "postgres"), { mode: 0o700 });
  for (const role of ["factory_app", "factory_migrator"])
    writeFileSync(join(root, "postgres", role), "synthetic-password", { mode: 0o600 });
  const file = join(root, "project.yaml");
  writeFileSync(file, example());
  const account = join(root, "account");
  writeFileSync(account, "owner@example.invalid", { mode: 0o600 });
  const settings = {
    ...env,
    FACTORY_TOKEN: token,
    FACTORY_SECRETS_ROOT: root,
    FACTORY_DATA_ROOT: root,
    FACTORY_ACCOUNT_FILE: account,
    FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
    FACTORY_CLAUDE_PROGRAM: join(root, "missing"),
    FACTORY_HOST_ID: "mac",
    FACTORY_INSTANCE_ID: "local",
    FACTORY_WORKFLOW_BUILD: "build-1",
    PGHOST: "127.0.0.1",
    PGDATABASE: "factory",
  };
  let rule: CodeHostResult<MergeRule>;
  standInSetup(() => rule);
  return async (read: CodeHostResult<MergeRule>) => {
    rule = read;
    const { status, stdout, stderr } = await invoke(["project", "setup", file], settings);
    expect(status, stderr).toBe(0);
    const [active, ...notes] = stdout.trimEnd().split("\n");
    expect(active ?? "").toMatch(/ is active\./);
    return notes.join("\n");
  };
}

const protectedBranch = {
  requiresChecks: true,
  requiresUpToDate: true,
  requiresMergeQueue: false,
  requiredApprovals: 0,
  requiresCodeOwnerReview: false,
  requiresConversationResolution: false,
};
const readRule = (changes: Partial<MergeRule>): CodeHostResult<MergeRule> => ({
  ok: true,
  value: { ...protectedBranch, ...changes },
});
const unknown = { status: "unknown", reason: "missing_permission" } as const;
const merges =
  "The factory merges a change itself, directly into the target branch, once it is approved, by you or by whoever " +
  "this project lets approve for you, and its checks have passed";

describe("projects", () => {
  afterEach(() => closeFixtures());

  it("project check keeps the shipped work type when an own file takes its name", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "project-shipped-type-")));
    fixtureCleanups.push(() => rmSync(folder, { recursive: true }));
    mkdirSync(join(folder, "work-types"));
    writeFileSync(join(folder, "work-types", "ticket_without_validation.yaml"), "[");
    const file = join(folder, "project.yaml");
    writeFileSync(file, example());
    const { status, stderr } = await invoke(["project", "check", file], { FACTORY_OWN_ROOT: folder });
    expect(status, stderr).toBe(0);
  });

  // Why: the operator has only this text to go by, and it must never quote a login or start the service instead.
  it("the project command names what is missing and refuses what it can't do", async () => {
    expect(await command([])).toMatch(/project inventory.*project idle/);
    expect(await command(["idle", "one"])).toMatch(/project idle/);
    expect(await command(["inventory", "one"])).toMatch(/project inventory/);
    expect(await command(["delete", "x"])).toBe("Deleting a project isn't supported.");
    expect(await command(["setup", "missing.yaml"])).toBe("Can't read the project file as UTF-8 text.");
    expect(await command(["setup", manifest])).toBe("Set FACTORY_TOKEN.");
    const wrong = await command(["setup", manifest], { ...(await loggedIn()).env, FACTORY_TOKEN: "synthetic_canary" });
    expect(wrong).toMatch(/^FACTORY_TOKEN is no valid login/);
    expect(!wrong.includes("synthetic_canary")).toBeTruthy();
  });

  describe("", () => {
    let loginFixture: Awaited<ReturnType<typeof loggedIn>>;
    beforeEach(async () => {
      loginFixture = await loggedIn();
    });

    it("rechecks package hosts when resuming an addition from before the open default", async () => {
      const { root, env, token } = loginFixture;
      const settings = { ...env, FACTORY_TOKEN: token };
      const { actor, principalScopeId } = await ownerLogin(settings);
      const request = {
        instanceId: actor.instanceId,
        principalScopeId,
        requestId: crypto.randomUUID(),
        repository: "octo/docs",
        linearTeam: "Docs",
        name: "docs",
        since: new Date().toISOString(),
      };
      await store(root, request);
      const paths = requestPaths(root, requestKey(request));
      writeFileSync(paths.draft, "interrupted draft", { mode: 0o600 });
      const packageHosts = ["registry.npmjs.org"];
      await findProject([paths.request, manifest, crypto.randomUUID()], settings, async () => example(), {
        repository: async () => ({
          ok: true,
          hostname: "github.com",
          account: "octo",
          repo: { owner: "octo", name: "docs" },
          baseBranch: "main",
          settings: {
            connector: "connector-github",
            connectorInstanceId: "github:gh:github.com:octo",
            externalRepoId: "octo:docs",
            baseRef: "main",
          },
          packageHosts,
        }),
        team: async () => expect.unreachable(),
      });
      expect(JSON.parse(readFileSync(paths.found, "utf8"))).toStrictEqual({
        ok: false,
        code: "package_hosts_missing",
        missingHosts: packageHosts,
      });
      expect(existsSync(paths.draft)).toBe(false);
    });

    // A read covers the entire installation. Reject a program or revoked device before opening the database.
    it("project commands require a current direct owner login", async () => {
      const { env, token, login } = loginFixture;
      const delegated = await login("create", "bot", "--via", "bridge");
      await login("revoke", "laptop");
      const stored = [crypto.randomUUID(), "policy.protected_paths"];
      const add = ["settings", "add", ...stored, "tools/**"];
      const board = await login("create", "board", "--channel", "web");
      expect(await command(add, { ...env, FACTORY_TOKEN: board })).toMatch(/terminal login/);
      for (const args of [
        ["inventory"],
        ["idle"],
        ["settings", "explain", ...stored],
        ["settings", "history", ...stored],
        add,
        ["settings", "allow-questions", stored[0] ?? "", "1"],
      ]) {
        const read = (FACTORY_TOKEN: string) => command(args, { ...env, FACTORY_TOKEN });
        expect(await read(delegated)).toMatch(/not a delegated one/);
        expect(await read(token)).toMatch(/no valid login/);
      }
    });

    // Why: a good token was called invalid when the login folder was what needed repair.
    it("setup names the login folder or store, not the token, when that is what is wrong", async () => {
      const { root, env, token } = loginFixture;
      const setup = (folder: Record<string, string>) =>
        command(["setup", manifest], { ...folder, FACTORY_TOKEN: token });
      expect(await setup({})).toBe(
        "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.",
      );
      writeFileSync(join(root, "logins"), "{");
      expect(await setup(env)).toBe("Login store is damaged or missing.");
      rmSync(join(root, "logins"));
      expect(await setup(env)).toBe("No login exists yet. Create one with: login create <device>");
    });

    // Why: without this, setup under open tickets blamed Claude for a mistake in the file, and the runner stopped at its start.
    it("setup refuses an effort that Claude doesn't have before it reads or changes anything else", async () => {
      const { root, env, token } = loginFixture;
      const file = join(root, "project.yaml");
      writeFileSync(file, example().replace(/effort: .*/, "effort: bogus"));
      const settings = {
        ...env,
        FACTORY_TOKEN: token,
        FACTORY_DATA_ROOT: root,
        FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
        FACTORY_CLAUDE_PROGRAM: join(root, "missing"),
        FACTORY_ACCOUNT_FILE: join(root, "missing"),
        FACTORY_HOST_ID: "mac",
        FACTORY_INSTANCE_ID: "local",
        FACTORY_WORKFLOW_BUILD: "build-1",
      };
      expect(await command(["setup", file], settings)).toBe("The profile ID, its model or its effort isn't valid.");
      writeFileSync(file, second.replace("provider: codex", "provider: hidden"));
      expect(await command(["setup", file], settings)).toMatch(
        /Profile second names a provider that this factory has no connector for. .*Claude, Codex, Antigravity/,
      );
      writeFileSync(file, second);
      expect(await command(["setup", file], settings)).toMatch(/Set FACTORY_CODEX_PROGRAM for profile second/);
      expect(await command(["setup", file], { ...settings, FACTORY_CODEX_PROGRAM: "codex" })).toBe(
        "FACTORY_CODEX_PROGRAM must be an absolute path",
      );
      writeFileSync(file, second.replace("codex, model: test", "agy, model: gemini-test"));
      expect(await command(["setup", file], settings)).toMatch(/Set FACTORY_AGY_PROGRAM for profile second/);
    });
  });

  // Why: a wrong ID was found only at the first ticket, or after minutes of starting, and the file couldn't be repaired.
  describe("", () => {
    let folder: string;
    beforeEach(() => {
      folder = realpathSync(mkdtempSync(join(tmpdir(), "project-check-")));
      fixtureCleanups.push(() => rmSync(folder, { recursive: true }));
    });

    it("a project file is checked by itself, before anything starts", async () => {
      const text = example();
      const file = join(folder, "project.yaml");
      const check = (content: string) => {
        writeFileSync(file, content);
        return invoke(["project", "check", file], {});
      };
      expect([(await check(text)).status, (await check(text)).stderr]).toStrictEqual([0, ""]);
      for (const text of [second, bound, withAgy, `${review}\nprofiles:`]) {
        const { status, stderr } = await check(text);
        expect(status, stderr).toBe(0);
      }
      // A file that already worked may have a fixed 64-character ID and no binding choices.
      const legacy = review.replace("profileId: main", `profileId: ${"a".repeat(64)}`);
      for (const map of [
        "{}",
        "{ lead: { chain: [] } }",
        "{ validator: { chain: [], distinct_provider_from: lead } }",
      ]) {
        const { status, stderr } = await check(`${legacy}\n  "project.bindings.{role}": ${map}`);
        expect(status, stderr).toBe(0);
      }
      for (const [from, to, said] of [
        ["0b1c:example", "0b1c", /linear:agent:<organization ID>:<organization name>/],
        ["github:gh:github.com:octo", "github:octo", /codeHostInstanceId github:gh:<hostname>:<account>/],
        [/projectId: .*/g, "projectId: widget", /line \d+: invalid_project/],
        [
          "workType: ticket_without_validation",
          "workType: nonsense",
          /has this workType\. .*: ticket_without_validation, ticket_with_review\./,
        ],
        [
          "workType: ticket_without_validation",
          "workType: secret_incident",
          /can.t run: it requires outputs.*: ticket_without_validation, ticket_with_review\./,
        ],
      ] as const) {
        const { status, stderr } = await check(text.replaceAll(from, to));
        expect(status).toBe(1);
        expect(stderr).toMatch(said);
      }
    });
  });

  describe("", () => {
    let folder: string;
    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), "project-check-"));
      fixtureCleanups.push(() => rmSync(folder, { recursive: true }));
    });

    for (const [name, text, reason] of [
      [
        "money limit",
        `${review}\n  spend.hard_cap: { variant: money, limit: { amount: "1", currency: EUR } }`,
        /line \d+: .*USD.*greater than zero/,
      ],
      ["external merge", `${review}\nmerge: external`, /line \d+: `merge: external` isn't supported yet\./],
      ["spending warning", `${review}\n  spend.warn_thresholds: [0]`, /line \d+: .*warning.*greater than zero/],
      [
        "research default",
        review.replace("workType: ticket_with_review", "workType: research"),
        /research.*individual ticket/,
      ],
      [
        "research default with profiles",
        second.replace("workType: ticket_with_review", "workType: research"),
        /research.*individual ticket/,
      ],
      ["primary model", review.replace(/^model: .*/m, "model: NOT_A_MODEL"), invalid],
      ["primary effort", review.replace("effort: high", "effort: turbo"), invalid],
      ["duplicate primary", second.replace("second:", "main:"), /already names/],
      [
        "additional effort",
        second.replace("test, effort: high", "test, effort: bogus"),
        new RegExp(`line ${line + 1}: .*effort`),
      ],
      // Its other models draw on an allowance of their own, which nothing here reads.
      ["Antigravity model of another maker", withAgy.replace("gemini-test", "claude-test"), invalid],
      ["unknown class without a binding", second.replace("modelClass: review", "modelClass: made_up"), /model class/],
      ["empty binding beside profiles", bound.replace("[main]", "[]").replace("[second]", "[]"), /one profile/],
      ["wrong model class", bound.replace("modelClass: review", "modelClass: coding"), /model class/],
      ["unknown profile", bound.replace("[second]", "[missing]"), /unknown profile/],
      ["repeated profile", bound.replace("[main]", "[main, main]"), /more than once/],
      ["inactive role", bound.replace("validator:", "researcher:"), /inactive role/],
      [
        "distinction from an inactive role",
        bound.replace("[second]", "[second], distinct_provider_from: researcher"),
        /inactive role/,
      ],
      [
        "work type with bindings",
        bound.replace("workType: ticket_with_review", "workType: typo"),
        /has this workType\. .*: ticket_without_validation, ticket_with_review\./,
      ],
      [
        "impossible distinction",
        bound
          .replace("provider: codex", "provider: claude")
          .replace("[second]", "[second], distinct_provider_from: lead"),
        /different providers/,
      ],
      [
        "distinction between two Codex profiles",
        `${bound.replace("[main]", "[writer]").replace("[second]", "[second], distinct_provider_from: lead")}\n  writer: { provider: codex, model: test, effort: high, modelClass: coding }`,
        /different providers/,
      ],
      ["incomplete role bindings", `${review}\n  "project.bindings.{role}": { lead: { chain: [main] } }`, /validator/],
      [
        "generated review name",
        second.replace("second:", "main-review:"),
        new RegExp(`^Project file, line ${line + 1}: .*taken by the generated review profile`),
      ],
    ] as const) {
      it(`project check explains a refused ${name}`, async () => {
        const file = join(folder, "project.yaml");
        writeFileSync(file, text);
        expect(await command(["check", file])).toMatch(reason);
      });
    }
  });

  // Why: a wrong path to a very large file cost its whole size in time and memory, only to be refused.
  describe("", () => {
    let folder: string;
    beforeEach(() => {
      folder = realpathSync(mkdtempSync(join(tmpdir(), "project-size-")));
      fixtureCleanups.push(() => rmSync(folder, { recursive: true }));
    });

    it("a project file is read only as far as its size limit, also in short reads", async () => {
      const file = join(folder, "short-reads.yaml");
      const report = shortReads(file);
      const check = async (content: string) => {
        writeFileSync(file, content);
        const { status, stderr } = await invoke(["project", "check", file], {});
        return { status, said: stderr.trim(), read: report() };
      };
      const stopped = { bytes: 65_537, wholeReads: 0, opened: 1, closed: 1 };
      for (const size of [100_000, 65_537]) {
        expect(await check("x".repeat(size))).toStrictEqual({
          status: 1,
          said: "The project file is larger than 64 KiB.",
          read: stopped,
        });
      }
      const text = `${example()}\n#`;
      const largest = text + "x".repeat(65_536 - Buffer.byteLength(text));
      expect(await check(largest)).toStrictEqual({ status: 0, said: "", read: { ...stopped, bytes: 65_536 } });
    });
  });

  describe("", () => {
    let folder: string;
    beforeEach(() => {
      folder = realpathSync(mkdtempSync(join(tmpdir(), "project-unreadable-")));
      fixtureCleanups.push(() => rmSync(folder, { recursive: true }));
    });

    it("a project file that can't be read or isn't UTF-8 is refused without quoting it", async () => {
      const binary = join(folder, "binary.yaml");
      writeFileSync(binary, Buffer.concat([Buffer.from("synthetic_canary: "), Buffer.from([0xff])]));
      // A folder can be opened but not read.
      for (const path of [join(folder, "missing.yaml"), folder, binary]) {
        expect(await command(["check", path])).toBe("Can't read the project file as UTF-8 text.");
      }
    });
  });

  // Why: the owner should learn before the first ticket how its change will reach the branch, and what will stop it.
  describe("", () => {
    let says: Awaited<ReturnType<typeof setupSays>>;
    beforeEach(async () => {
      says = await setupSays();
    });

    it("setup says how changes get merged directly and what has to be there before", async () => {
      expect(await says(readRule({}))).toBe(`${merges}.`);
      expect(
        await says(
          readRule({ requiredApprovals: 1, requiresCodeOwnerReview: true, requiresConversationResolution: true }),
        ),
      ).toBe(
        `${merges}; GitHub also requires 1 approving review(s) and a review by a code owner and resolved conversations, ` +
          "which the factory doesn't provide.",
      );
      expect(await says(readRule({ requiredApprovals: unknown }))).toBe(
        `${merges}; it couldn't be read which reviews GitHub requires there.`,
      );
      for (const [changes, lacking] of [
        [{ requiresChecks: false }, "GitHub requires no check"],
        [{ requiresUpToDate: false }, "GitHub doesn't require a branch to be up to date"],
      ] as const) {
        expect((await says(readRule(changes))).startsWith(`${merges}. ${lacking}`)).toBeTruthy();
      }
    });

    it("setup says that the factory uses a required merge queue", async () => {
      // The queue can be known although the other rules aren't.
      for (const changes of [{}, unknown]) {
        expect(await says(readRule({ ...changes, requiresMergeQueue: true }))).toBe(
          "The target branch requires a merge queue, so the factory uses it for approved changes.",
        );
      }
    });

    it("setup goes on and says so when the rules of the target branch can't be read", async () => {
      const reads: CodeHostResult<MergeRule>[] = [
        { ok: false, error: { kind: "unavailable", statusCode: null, retryable: false, reason: "unavailable" } },
        readRule(unknown),
        readRule({ requiresMergeQueue: unknown }),
        readRule({ requiresUpToDate: null }),
      ];
      for (const read of reads) {
        expect(await says(read)).toMatch(/^It couldn't be read whether GitHub requires checks/);
      }
    });
  });
});
