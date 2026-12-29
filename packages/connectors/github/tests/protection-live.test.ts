import { describe, expect, it } from "bun:test";
import { auditProtection, readConfig } from "./protection-audit.ts";

describe("protection live", () => {
  // Why: the test timer cannot interrupt a synchronous command, and CLI errors may contain local details.
  it("live guard configuration bounds both CLI commands and redacts their failures", () => {
    for (const [file, env, message] of [
      ["git", {}, "Could not read the Git origin. Set GITHUB_REPO."],
      ["gh", { GITHUB_REPO: "octo/widget" }, "Could not read the GitHub account."],
    ] as const) {
      const calls: unknown[] = [];
      expect(() =>
        readConfig(env, (file, _args, options) => {
          calls.push([file, options.timeout, options.killSignal, options.stdio]);
          throw new Error("upstream error with local details");
        }),
      ).toThrow(expect.objectContaining({ message }));
      expect(calls).toStrictEqual([[file, 5000, "SIGKILL", ["ignore", "pipe", "ignore"]]]);
    }
  });

  // Why: the absent-check probe must see the branch rules to prove that the name is absent.
  it("live guard audit refuses an unreadable branch rules response for the absent check", async () => {
    const config = readConfig(
      {
        GITHUB_ACCOUNT: "octo",
        GITHUB_REPO: "octo/widget",
        GITHUB_EXPECT_GUARD: "not_enforced",
      },
      () => expect.unreachable(),
    );
    let rulesReads = 0;
    const sha = "a".repeat(40);
    const fetchPage = async (request: Request) => {
      expect(request.method).toBe("GET");
      const root = "/repos/octo/widget";
      switch (new URL(request.url).pathname) {
        case "/user":
          return Response.json({ login: "octo", id: 21 });
        case root:
          return Response.json({
            full_name: "octo/widget",
            owner: { login: "octo", type: "User" },
            default_branch: "main",
            visibility: "public",
            permissions: { pull: true },
          });
        case `${root}/git/ref/heads/main`:
          return Response.json({
            ref: "refs/heads/main",
            url: `https://api.github.com${root}/git/refs/heads/main`,
            object: { sha, type: "commit" },
          });
        case `${root}/rules/branches/main`:
          return ++rulesReads === 2 ? Response.json({}, { status: 503 }) : Response.json([]);
        default:
          return Response.json({}, { status: 404 });
      }
    };
    await expect(auditProtection(config, fetchPage, async () => "synthetic-token")).rejects.toThrow(
      /required_status_check/,
    );
    expect(rulesReads).toBe(2);
  });
});
