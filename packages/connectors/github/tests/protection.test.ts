import { describe, expect, it } from "bun:test";
import { ghExecutor } from "@acharapakha/factory-connectors/github";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { auditProtection } from "./protection-audit.ts";
import { configuredProtection } from "./protection-programs.ts";

const guard = `
name: poc-merge-guard
on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited]
permissions:
  contents: read
jobs:
  poc-merge-guard:
    name: poc-merge-guard
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - name: Refuse poc/* heads and commits that a poc/* branch points at
        env:
          GH_TOKEN: \${{ github.token }}
          REPO: \${{ github.repository }}
          HEAD_REF: \${{ github.event.pull_request.head.ref }}
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
        run: |
          set -euo pipefail
          names=$(gh api "repos/$REPO/commits/$HEAD_SHA/branches-where-head" --jq '.[].name')
          printf 'guard=main-v3 event=%s\\n%s\\n' "$GITHUB_EVENT_NAME" "$names"
          while IFS= read -r ref; do
            case "$ref" in
              poc/*) echo "::error::poc/* branches never merge to main"; exit 1 ;;
            esac
          done <<< "$HEAD_REF"$'\\n'"$names"
`;

const forcedConfig = {
  GITHUB_REPO: "octo/widget",
  GITHUB_ACCOUNT: "octo",
  GITHUB_HOSTNAME: "github.example",
  GITHUB_DEFAULT_BRANCH: "release/next",
};

describe("protection", () => {
  for (const [status, env] of [
    ["enforced", {}],
    ["not_enforced", { ...forcedConfig, GITHUB_EXPECT_GUARD: "not_enforced" }],
    ["unverifiable", { ...forcedConfig, GITHUB_EXPECT_GUARD: "unverifiable" }],
  ] as const) {
    const name = "audits live GitHub repository protection with read-only GET requests";
    it(status === "enforced" ? name : `${name}: ${status}`, async () => {
      const commands: string[][] = [];
      standInFor({
        git: ({ args }) => {
          commands.push(["git", ...args]);
          expect(args).toStrictEqual(["config", "--get", "remote.origin.url"]);
          return { stdout: "git@github.com:octo/widget.git\n" };
        },
        gh: ({ args }) => {
          commands.push(["gh", ...args]);
          if (args[0] === "api") {
            expect(args).toStrictEqual([
              "api",
              "--hostname",
              "github.com",
              "--method",
              "GET",
              "user",
              "--jq",
              ".login",
            ]);
            return { stdout: "octo\n" };
          }
          expect(args).toStrictEqual([
            "auth",
            "token",
            "--hostname",
            env.GITHUB_HOSTNAME ?? "github.com",
            "--user",
            "octo",
          ]);
          return { stdout: "synthetic-token\n" };
        },
      });
      const config = configuredProtection(env);
      expect(config.expected).toBe(status);
      expect(config.account).toBe("octo");
      expect(config.repo).toStrictEqual({
        owner: "octo",
        name: "widget",
        defaultBranch: env.GITHUB_DEFAULT_BRANCH ?? "main",
      });
      expect(commands.map(([program]) => program)).toStrictEqual(status === "enforced" ? ["git", "gh"] : []);

      const branch = config.repo.defaultBranch;
      const root = "/repos/octo/widget";
      const [commit, rootTree, githubTree, workflowsTree, blob] = ["a", "b", "c", "d", "e"].map((char) =>
        char.repeat(40),
      );
      const rule = {
        type: "required_status_checks",
        parameters: { required_status_checks: [{ context: "poc-merge-guard", integration_id: 15368 }] },
      };
      const branchRule = { ...rule, ruleset_id: 7, ruleset_source_type: "Repository", ruleset_source: "octo/widget" };
      const routes: Record<string, unknown> = {
        "/user": { id: 21, login: "octo" },
        [root]: {
          full_name: "octo/widget",
          owner: { login: "octo", type: "User" },
          default_branch: branch,
          visibility: "public",
          permissions: { pull: true },
        },
        [`${root}/git/ref/heads/${branch}`]: {
          ref: `refs/heads/${branch}`,
          url: `${config.hostname === "github.com" ? "https://api.github.com" : `https://${config.hostname}/api/v3`}${root}/git/refs/heads/${branch}`,
          object: { sha: commit, type: "commit" },
        },
        [`${root}/rules/branches/${branch}`]: status === "not_enforced" ? [] : [branchRule],
        [`${root}/rulesets/7`]: {
          id: 7,
          target: "branch",
          source_type: "Repository",
          source: "octo/widget",
          enforcement: "active",
          current_user_can_bypass: "never",
          ...(status === "enforced" && { bypass_actors: [] }),
          rules: [rule],
        },
        [`${root}/git/commits/${commit}`]: { sha: commit, tree: { sha: rootTree } },
        [`${root}/git/trees/${rootTree}`]: {
          sha: rootTree,
          truncated: false,
          tree: [{ type: "tree", path: ".github", sha: githubTree }],
        },
        [`${root}/git/trees/${githubTree}`]: {
          sha: githubTree,
          truncated: false,
          tree: [{ type: "tree", path: "workflows", sha: workflowsTree }],
        },
        [`${root}/git/trees/${workflowsTree}`]: {
          sha: workflowsTree,
          truncated: false,
          tree: [{ type: "blob", path: "poc-merge-guard.yml", sha: blob }],
        },
        [`${root}/git/blobs/${blob}`]: {
          sha: blob,
          encoding: "base64",
          size: Buffer.byteLength(guard),
          content: Buffer.from(guard).toString("base64"),
        },
        [`${root}/actions/workflows/poc-merge-guard.yml`]: {
          id: 8,
          name: "poc-merge-guard",
          path: ".github/workflows/poc-merge-guard.yml",
          state: "active",
        },
      };
      await auditProtection(
        config,
        async (request) => {
          expect(request.method).toBe("GET");
          expect(request.headers.get("authorization")).toBe("Bearer synthetic-token");
          const path = new URL(request.url).pathname.replace(/^\/api\/v3/, "");
          if (!Object.hasOwn(routes, path)) expect.unreachable(`Unexpected GET ${path}`);
          return Response.json(routes[path]);
        },
        ghExecutor(),
      );
    });
  }
});
