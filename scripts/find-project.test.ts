import { describe, expect, it } from "bun:test";
import { checkProject } from "./find-project.ts";

const files = new Map([
  ["/plugin/.claude-plugin/plugin.json", JSON.stringify({ name: "test" })],
  ["/plugin/.mcp.json", JSON.stringify({ mcpServers: { linear: { url: "https://mcp.linear.app/mcp" } } })],
]);

function invoke(repo: string, team = "docs", plugin = files) {
  const lines: string[] = [];
  const result = checkProject(
    [repo, team, "/bin/claude", "/plugin"],
    (line) => lines.push(line),
    {
      github: async (name) => {
        expect(name).toBe(repo);
        return name === "example/docs" ? { ok: true } : { ok: false, code: "repository_not_found" };
      },
      linear: async (name, options) => {
        expect(name).toBe(team);
        expect(options).toEqual({
          agent: { executable: "/bin/claude", pluginDir: "/plugin", plugin: "test", server: "linear" },
        });
        return name === "docs" ? { ok: true } : { ok: false, code: "team_not_found" };
      },
    },
    (file) => plugin.get(file) ?? expect.unreachable(file),
  );
  return { lines, result };
}

describe("find project", () => {
  it("the project lookup script emits only yes, no and refusal codes", async () => {
    for (const [repo, team, ok, expected] of [
      ["example/docs", "docs", true, ["yes", "yes"]],
      ["example/missing", "docs", false, ["no repository_not_found", "yes"]],
      ["example/docs", "missing", false, ["yes", "no team_not_found"]],
    ] as const) {
      const { result, lines } = invoke(repo, team);
      expect(await result).toBe(ok);
      expect(lines).toEqual([...expected]);
    }
  });

  it("the project lookup requires exactly one trusted Linear server", async () => {
    const plugin = new Map(files);
    plugin.set(
      "/plugin/.mcp.json",
      JSON.stringify({
        mcpServers: {
          first: { url: "https://mcp.linear.app/mcp" },
          second: { url: "https://mcp.linear.app/mcp" },
        },
      }),
    );
    const { result, lines } = invoke("example/docs", "docs", plugin);
    await expect(result).rejects.toThrow("Invalid Linear plugin");
    expect(lines).toEqual(["yes"]);
  });
});
