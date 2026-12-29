// Run by hand with a known writable repository, team and trusted Linear plugin.
// Report only yes, no and refusal codes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findGitHubRepository } from "../packages/connectors/github/src/index.ts";
import { findLinearTeam } from "../packages/connectors/linear-agent/src/index.ts";

export async function checkProject(
  args: readonly string[],
  write: (line: string) => void = console.log,
  lookups: {
    github: (repo: string) => Promise<{ ok: true } | { ok: false; code: string }>;
    linear: (...args: Parameters<typeof findLinearTeam>) => Promise<{ ok: true } | { ok: false; code: string }>;
  } = { github: findGitHubRepository, linear: findLinearTeam },
  read = (file: string) => readFileSync(file, "utf8"),
) {
  const [repository, query, executable, pluginDir] = args;
  if (!repository || !query || !executable || !pluginDir) throw new Error("Missing lookup inputs");
  const github = await lookups.github(repository);
  write(github.ok ? "yes" : `no ${github.code}`);

  const { name: plugin } = JSON.parse(read(join(pluginDir, ".claude-plugin/plugin.json")));
  const { mcpServers } = JSON.parse(read(join(pluginDir, ".mcp.json")));
  const servers = Object.entries<{ url?: string }>(mcpServers).filter(
    ([, s]) => s.url === "https://mcp.linear.app/mcp",
  );
  const server = servers[0]?.[0];
  if (typeof plugin !== "string" || servers.length !== 1 || !server) throw new Error("Invalid Linear plugin");
  const linear = await lookups.linear(query, { agent: { executable, pluginDir, plugin, server } });
  write(linear.ok ? "yes" : `no ${linear.code}`);
  return github.ok && linear.ok;
}

if (
  import.meta.main &&
  !(await checkProject(process.argv.slice(2)).catch(() => {
    console.log("no");
    return false;
  }))
) {
  process.exitCode = 1;
}
