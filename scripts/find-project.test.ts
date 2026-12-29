import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("the project lookup script emits only yes, no and refusal codes", () => {
  const plugin = mkdtempSync(join(tmpdir(), "find-project-plugin-"));
  onTestFinished(() => rmSync(plugin, { recursive: true, force: true }));
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "test" }));
  writeFileSync(
    join(plugin, ".mcp.json"),
    JSON.stringify({ mcpServers: { test: { url: "https://mcp.linear.app/mcp" } } }),
  );
  const preload = `
    import { registerHooks } from 'node:module';
    const fixtures = new Map([
      ['github', 'export const findGitHubRepository = (repo) => repo === "example/docs" ? {ok: true, baseBranch: "private-branch", settings: {connector: "connector-github", connectorInstanceId: "github:gh:github.com:private-account", externalRepoId: "example:docs", baseRef: "private-branch"}} : {ok: false, code: "repository_not_found"}'],
      ['linear-agent', 'export const findLinearTeam = () => ({ok: true, organization: {slug: "private-workspace"}, team: {key: "PRIVATE"}, settings: {connector: "connector-linear", connectorInstanceId: "linear:agent:private-org:private-workspace", allowedTeamIds: ["private-team"]}})'],
    ]);
    registerHooks({ resolve(specifier, context, next) {
      for (const [connector, source] of fixtures) {
        if (specifier === '../packages/connectors/' + connector + '/src/index.ts')
          return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      }
      return next(specifier, context);
    } });
  `;
  const script = fileURLToPath(new URL("./find-project.live.ts", import.meta.url));
  const invoke = (repo: string) =>
    execFileSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, script, repo, "docs", "claude", plugin],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  expect(invoke("example/docs")).toBe("yes\nyes\n");
  expect(() => invoke("example/missing")).toThrow(
    expect.objectContaining({ status: 1, stdout: "no repository_not_found\nyes\n", stderr: "" }),
  );
});
