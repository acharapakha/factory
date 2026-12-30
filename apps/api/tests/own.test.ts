// The owner's own layer over HTTP, with a real folder and synthetic Git history.
import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { acceptOwn, listOwn } from "@acharapakha/factory-platform/own";

import { ownBindings } from "../src/bindings/own.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";
import { clientAuth } from "./fixtures/items-service.ts";

function gitStandIn() {
  let head = "";
  let staged = "";
  let committed = "";
  let stagedPaths: readonly string[] = [];
  let commits = 0;
  const history = new Map<string, string>();
  const run: NonNullable<Parameters<typeof listOwn>[1]> = async (root, args, stdin) => {
    const [command] = args;
    const paths = args.slice(args.indexOf("--") + 1);
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile() && !file.parentPath.startsWith(join(root, ".git")))
      .map((file) => join(file.parentPath, file.name).slice(root.length + 1))
      .filter((file) => !args.includes("--") || !paths.length || paths.some((path) => file.startsWith(path)));
    let stdout = "";
    let code = 0;
    switch (command) {
      case "init":
        writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main");
        break;
      case "add":
        staged = JSON.stringify(files.map((file) => [file, readFileSync(join(root, file), "utf8")]));
        stagedPaths = paths.length ? paths : files;
        break;
      case "ls-files":
        stdout = files.map((file) => `${args.includes("--stage") ? "100644 " : ""}${file}\0`).join("");
        break;
      case "rev-parse":
        stdout = head;
        code = head ? 0 : 1;
        break;
      case "diff":
        code = staged === committed ? 0 : 1;
        break;
      case "commit": {
        head = (++commits).toString(16).padStart(40, "0");
        committed = staged;
        const entry = [head, String(Math.floor(Date.now() / 1000)), stdin?.toString() ?? ""].join("\0");
        for (const path of stagedPaths) history.set(path, entry);
        break;
      }
      case "log": {
        const requested = paths[0] ?? "";
        stdout = history.get(requested) ?? [...history].find(([path]) => path.startsWith(`${requested}/`))?.[1] ?? "";
        break;
      }
      default:
        throw new Error(`Unexpected Git command ${command}`);
    }
    return { code, stdout, bytes: Buffer.from(stdout) };
  };
  return run;
}

async function service() {
  const home = privateRoot();
  const root = join(home, "own");
  const owner = principal("owner-own");
  const git = gitStandIn();
  const bound = ownBindings(root, async ({ actor }) => actor.actorId === owner.actor.actorId, git);
  serveSdk(
    {
      clientAuth: clientAuth("own"),
      checks: {
        protectedValues: ["protected-value"],
        scanner: {
          scan: async (bytes) => ({
            ok: true,
            value: Buffer.from(bytes).includes('key = "synthetic-key"')
              ? [
                  {
                    kind: "rule",
                    rule: "generic-api-key",
                    startLine: 1,
                    startColumn: 1,
                    endLine: 1,
                    endColumn: 2,
                    scanDigest: "digest",
                  },
                ]
              : [],
          }),
        },
      },
    },
    bound,
  );
  const as = (who: string) => createClient({ baseUrl, token: `token-${who}` });
  const add = (who: string, content: string, fields: object = {}) =>
    as(who).addOwn({
      requestId: randomUUID(),
      kind: "skill",
      name: "greeting",
      files: [{ path: "SKILL.md", content }],
      why: "Greet people",
      ...fields,
    });
  return { root, as, add, git };
}

const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

describe("own", () => {
  afterEach(() => closeFixtures());
  // Why: what stands here is added to the rules of every agent, so whoever may write it steers all of them.
  it("only the owner's login may add, list and undo", async () => {
    const { root, as, add } = await service();
    for (const who of ["chat", "program", "stranger"]) {
      await expect(add(who, "Say hello."), who).rejects.toSatisfy(problem("access_denied"));
      await expect(as(who).listOwn(), who).rejects.toSatisfy(problem("access_denied"));
      await expect(as(who).undoOwn({ requestId: randomUUID(), commit: "abcd" }), who).rejects.toSatisfy(
        problem("access_denied"),
      );
    }
    await expect(add("leaving", "Say hello.")).rejects.toSatisfy(problem("unauthenticated"));
    if (existsSync(root)) expect.unreachable();

    const { answer } = await add("owner", "Say hello.");
    if (answer.variant !== "changed") expect.unreachable();
    expect(readFileSync(join(root, "skills/greeting/SKILL.md"), "utf8")).toBe("Say hello.");
    const listed = await as("owner").listOwn();
    if (listed.answer.variant !== "listed") expect.unreachable(JSON.stringify(listed.answer));
    const [{ time, ...entry } = expect.unreachable("nothing is listed"), ...others] = listed.answer.entries;
    const { commit } = answer;
    expect(entry).toStrictEqual({ kind: "skill", name: "greeting", state: "on", commit, why: "Greet people" });
    if (!(Math.abs(Date.now() - Date.parse(time)) < 60_000)) expect.unreachable();
    expect(others).toStrictEqual([]);
  });

  // Why: the list must not call a connector or tool on whose code the owner hasn't accepted, or still ask for a yes already given.
  it("a connector or tool is on only while its files are the ones that the owner accepted", async () => {
    const { root, as, add, git } = await service();
    const files = [{ path: "connector.yaml", content: "kind: work-source\n" }];
    const hostFiles = [{ path: "connector.yaml", content: "kind: code-host\n" }];
    const connector = { kind: "connector", name: "tracker", files };
    const codeHost = { kind: "connector", name: "host", files: hostFiles };
    await add("owner", "", connector);
    await add("owner", "", codeHost);
    await add("owner", "", { kind: "tool", name: "lookup" });
    const states = async () => {
      const { answer } = await as("owner").listOwn();
      if (answer.variant !== "listed") expect.unreachable(JSON.stringify(answer));
      return answer.entries.map(({ name, state }) => [name, state]);
    };
    const waiting = [
      ["lookup", "waiting"],
      ["host", "waiting"],
      ["tracker", "waiting"],
    ];
    expect(await states()).toStrictEqual(waiting);
    const accept = async (kind: "connector" | "tool", name: string) => {
      const digest =
        (await listOwn(root, git)).find((entry) => entry.name === name)?.digest ?? expect.unreachable(`no ${name}`);
      expect(await acceptOwn(root, name, digest, kind, git)).toBe(true);
    };
    await accept("connector", "tracker");
    await accept("connector", "host");
    expect(await states()).toStrictEqual([
      ["lookup", "waiting"],
      ["host", "on"],
      ["tracker", "on"],
    ]);
    await accept("tool", "lookup");
    expect(await states()).toStrictEqual([
      ["lookup", "on"],
      ["host", "on"],
      ["tracker", "on"],
    ]);
    await add("owner", "", { ...connector, files: [...files, { path: "index.ts", content: "export {};\n" }] });
    await add("owner", "", { ...codeHost, files: [...hostFiles, { path: "index.ts", content: "export {};\n" }] });
    expect(await states()).toStrictEqual([
      ["lookup", "on"],
      ["host", "waiting"],
      ["tracker", "waiting"],
    ]);
  });

  // Why: the folder's history keeps a key for good, and every agent would read it.
  it("a key in the content or the reason is refused before anything is written", async () => {
    const { root, add } = await service();
    await expect(add("owner", 'first line\nkey = "synthetic-key"\n')).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "It is protected-value.")).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "Say hello.", { why: "Uses protected-value" })).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "Say hello.", { why: 'key = "synthetic-key"' })).rejects.toSatisfy(
      problem("quarantined"),
    );
    if (existsSync(root)) expect.unreachable();
  });
});
