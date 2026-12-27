// Run by hand with a known writable repository, team and trusted Linear plugin.
// Report only checked fields and codes. Keep account names and agent output private.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findGitHubRepository } from "../packages/connectors/github/src/index.ts";
import { findLinearTeam } from "../packages/connectors/linear-agent/src/index.ts";

async function check() {
  const [repository, query, executable, pluginDir] = process.argv.slice(2);
  if (!repository || !query || !executable || !pluginDir) {
    console.error("Expected OWNER/REPO TEAM CLAUDE_EXECUTABLE LINEAR_PLUGIN_DIR");
    return false;
  }
  const github = await findGitHubRepository(repository);
  console.log("GitHub", github.ok ? { baseBranch: github.baseBranch, push: true } : github.code);

  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  const { mcpServers } = JSON.parse(readFileSync(join(pluginDir, ".mcp.json"), "utf8"));
  const servers = Object.entries<{ url?: string }>(mcpServers).filter(
    ([, s]) => s.url === "https://mcp.linear.app/mcp",
  );
  const server = servers[0]?.[0];
  if (typeof plugin !== "string" || servers.length !== 1 || !server) return false;
  const linear = await findLinearTeam(query, { agent: { executable, pluginDir, plugin, server } });
  console.log("Linear", linear.ok ? { workspace: linear.organization.slug, team: linear.team.key } : linear.code);
  return github.ok && linear.ok;
}

if (import.meta.main && !(await check().catch(() => false))) {
  console.error("Project lookup failed");
  process.exitCode = 1;
}
