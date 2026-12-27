// Run by hand with a known writable repository, team and trusted Linear plugin.
// Report only yes, no and refusal codes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findGitHubRepository } from "../packages/connectors/github/src/index.ts";
import { findLinearTeam } from "../packages/connectors/linear-agent/src/index.ts";

async function check() {
  const [repository, query, executable, pluginDir] = process.argv.slice(2);
  if (!repository || !query || !executable || !pluginDir) throw new Error("Missing lookup inputs");
  const github = await findGitHubRepository(repository);
  console.log(github.ok ? "yes" : `no ${github.code}`);

  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  const { mcpServers } = JSON.parse(readFileSync(join(pluginDir, ".mcp.json"), "utf8"));
  const servers = Object.entries<{ url?: string }>(mcpServers).filter(
    ([, s]) => s.url === "https://mcp.linear.app/mcp",
  );
  const server = servers[0]?.[0];
  if (typeof plugin !== "string" || servers.length !== 1 || !server) throw new Error("Invalid Linear plugin");
  const linear = await findLinearTeam(query, { agent: { executable, pluginDir, plugin, server } });
  console.log(linear.ok ? "yes" : `no ${linear.code}`);
  return github.ok && linear.ok;
}

if (
  import.meta.main &&
  !(await check().catch(() => {
    console.log("no");
    return false;
  }))
) {
  process.exitCode = 1;
}
