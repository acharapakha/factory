import { describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { checkChangedContracts, clientPackagePaths, touchesAny } from "./check-changed-contracts.ts";

const ROOT = resolve(import.meta.dirname, "..");
const BASE = "a".repeat(40);

interface Call {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

function runWith(
  changed: readonly string[],
  {
    untracked = [] as readonly string[],
    env = { BASE: "origin/main", GH_TOKEN: "user-token", CLIENT_ARCHIVE: "/tmp/cached.tgz" } as NodeJS.ProcessEnv,
    exitCodes = {} as Readonly<Record<string, number>>,
  } = {},
) {
  const calls: Call[] = [];
  const errors: string[] = [];
  const status = checkChangedContracts({
    root: ROOT,
    env,
    stderr: (line) => errors.push(line),
    git(args) {
      if (args[0] === "rev-parse" || args[0] === "merge-base") {
        return env.BASE === "missing" ? { status: 1, stdout: "" } : { status: 0, stdout: `${BASE}\n` };
      }
      if (args[0] === "diff") return { status: 0, stdout: changed.map((file) => `${file}\0`).join("") };
      if (args[0] === "ls-files") return { status: 0, stdout: untracked.map((file) => `${file}\0`).join("") };
      throw new Error(`Unexpected git call: ${args.join(" ")}`);
    },
    pnpm(args, cwd, callEnv) {
      calls.push({ args, cwd, env: callEnv });
      const key = args.join(" ");
      return exitCodes[key] ?? 0;
    },
  });
  return { status, calls, errors };
}

describe("check changed contracts", () => {
  it("selects exactly the files and folders that go into the client package", () => {
    const paths = clientPackagePaths(ROOT);
    const covered = (...files: string[]) => files.every((file) => touchesAny([file], paths));
    const ignored = (...files: string[]) => files.every((file) => !touchesAny([file], paths));

    expect(
      covered(
        "LICENSE",
        "pnpm-lock.yaml",
        "tsconfig.base.json",
        "scripts/apple-words.ts",
        "apps/cli/src/preview-refusal.ts",
        "apps/cli/src/refusal-message.ts",
        "apps/cli/src/review-text.ts",
        "apps/cli/src/status-text.ts",
        "apps/cli/src/timing-text.ts",
        "packages/contracts/client-release.json",
        "packages/contracts/client/CHANGES.md",
        "packages/contracts/client/README.md",
        "packages/contracts/documents/openapi.public.v1.json",
        "packages/contracts/documents/openapi.instance.v1.json",
        "packages/contracts/documents/schema-validators.ts",
        "packages/contracts/documents/sdk.ts",
        "packages/contracts/fixtures/clients/board-cases.json",
        "packages/contracts/fixtures/valid/work/WorkList/two-items.json",
        "packages/contracts/src/sdk.ts",
        "packages/contracts/src/words/en.json",
      ),
    ).toBe(true);

    expect(
      ignored(
        "apps/worker/src/main.ts",
        "apps/cli/src/attach.ts",
        "apps/cli/src/commands.ts",
        "apps/cli/src/send-back.ts",
        "packages/contracts/CHARTER.md",
        "packages/contracts/events/events.yaml",
        "packages/contracts/mcp/tools.yaml",
        "packages/contracts/published/baseline.json",
        "packages/contracts/temporal/activities/work.example.v1.yaml",
        "packages/contracts/tests/client-package.test.ts",
      ),
    ).toBe(true);

    // Follows newly extracted runtime imports while ignoring type-only imports in runtime scripts.
    const virtual = new Map<string, string>([
      [
        resolve(ROOT, "scripts/apple-words.ts"),
        [
          'import type { Ignored } from "../apps/cli/src/commands.ts";',
          'import { type AlsoIgnored } from "../apps/cli/src/send-back.ts";',
          'import { extraWord } from "../apps/cli/src/extra-word.ts";',
        ].join("\n"),
      ],
      [resolve(ROOT, "apps/cli/src/extra-word.ts"), "export const extraWord = 'ok';\n"],
    ]);
    const virtualPaths = clientPackagePaths(ROOT, (path) => virtual.get(path));
    expect(touchesAny(["apps/cli/src/extra-word.ts"], virtualPaths)).toBe(true);
    expect(touchesAny(["apps/cli/src/commands.ts"], virtualPaths)).toBe(false);
    expect(touchesAny(["apps/cli/src/send-back.ts"], virtualPaths)).toBe(false);
  });

  it("skips the client comparison when the change does not touch the client package", () => {
    expect(runWith(["apps/worker/src/main.ts", "apps/cli/src/attach.ts"])).toMatchObject({
      status: 0,
      calls: [],
    });

    // Non-client contract changes run only the contract checks, not the client package comparison.
    const internalContract = runWith(["packages/contracts/temporal/activities/work.example.v1.yaml"]);
    expect(internalContract.status).toBe(0);
    expect(internalContract.calls.map((call) => call.args)).toStrictEqual([
      ["run", "check"],
      ["run", "compat", "--base", BASE, "--allow-missing-oasdiff"],
    ]);
  });

  it("runs the client comparison without a login when client inputs change and continues with the rest", () => {
    // Terminal words copied into the client package outside packages/contracts run the client check without login.
    const cliWords = runWith(["apps/cli/src/refusal-message.ts"]);
    expect(cliWords.status).toBe(0);
    expect(cliWords.calls).toHaveLength(1);
    expect(cliWords.calls[0]?.args).toStrictEqual([
      "--filter",
      "@acharapakha/factory-contracts",
      "client-package",
      "check",
      "--allow-unfetched",
    ]);
    expect(cliWords.calls[0]?.cwd).toBe(ROOT);
    expect(cliWords.calls[0]?.env.GH_TOKEN).toBeUndefined();
    expect(cliWords.calls[0]?.env.CLIENT_ARCHIVE).toBeUndefined();
    expect(cliWords.calls[0]?.env.NODE_USE_ENV_PROXY).toBe("1");

    // Untracked client files also trigger the comparison.
    const untrackedExample = runWith([], {
      untracked: ["packages/contracts/fixtures/valid/work/WorkList/new.json"],
    });
    expect(untrackedExample.calls.map((call) => call.args)).toStrictEqual([
      ["--filter", "@acharapakha/factory-contracts", "client-package", "check", "--allow-unfetched"],
      ["run", "check"],
      ["run", "compat", "--base", BASE, "--allow-missing-oasdiff"],
    ]);

    // When the client release could not be fetched (exit 0) or failed (exit 1), the remaining contract checks still run.
    const offline = runWith(["packages/contracts/src/words/en.json"], {
      exitCodes: { "--filter @acharapakha/factory-contracts client-package check --allow-unfetched": 0 },
    });
    expect(offline.status).toBe(0);
    expect(offline.calls.map((call) => call.args)).toStrictEqual([
      ["--filter", "@acharapakha/factory-contracts", "client-package", "check", "--allow-unfetched"],
      ["run", "check"],
      ["run", "compat", "--base", BASE, "--allow-missing-oasdiff"],
    ]);

    const offlineWithBrokenContract = runWith(["packages/contracts/src/words/en.json"], {
      exitCodes: { "run check": 1 },
    });
    expect(offlineWithBrokenContract.status).toBe(1);

    const removedWord = runWith(["packages/contracts/src/words/en.json"], {
      exitCodes: { "--filter @acharapakha/factory-contracts client-package check --allow-unfetched": 1 },
    });
    expect(removedWord.status).toBe(1);
    expect(removedWord.calls).toHaveLength(3);

    const missingBase = runWith(["packages/contracts/src/words/en.json"], { env: { BASE: "missing" } });
    expect(missingBase.status).toBe(1);
    expect(missingBase.errors).toStrictEqual([
      "Cannot find the starting commit for contract checks. Set BASE to the starting commit and rerun pnpm run check:changed.",
    ]);
  });
});
