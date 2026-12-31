import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginsFor } from "../../../apps/api/src/bindings/logins.ts";
import { factoryCommand, places, type StartSystem } from "../factory.ts";

test("the launcher connects named MCP clients with private credentials and explicit grants", async () => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), "factory-mcp-"));
  try {
    const env = { FACTORY_HOME: home, FACTORY_PORT: "8190", PATH: home };
    const { logins } = places(undefined, env);
    mkdirSync(logins, { mode: 0o700 });
    for (const program of ["factory", "claude", "codex"]) writeFileSync(join(home, program), "", { mode: 0o700 });
    const devices = loginsFor({ FACTORY_LOGIN_ROOT: logins });
    const owner = (await devices.create("terminal"))();
    writeFileSync(join(home, "client.json"), JSON.stringify({ url: "http://127.0.0.1:8190", token: owner }), {
      mode: 0o600,
    });

    const calls: { program: string; args: readonly string[] }[] = [];
    const lines: string[] = [];
    let registrationFails = false;
    const system: StartSystem = {
      async run(program, args, settings) {
        expect(settings.FACTORY_TOKEN).toBeUndefined();
        expect(settings.FACTORY_TOKEN_FILE).toBeUndefined();
        calls.push({ program, args });
        return registrationFails ? undefined : "";
      },
      output: { log: (line) => lines.push(line), error: (line) => lines.push(line) },
    };
    const connect = (client: string, name: string, ...args: string[]) =>
      factoryCommand(["mcp", "connect", client, name, ...args], env, system);

    async function checkLogin(name: string, origin: string) {
      const file = join(home, `mcp-${name}.login`);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const token = readFileSync(file, "utf8").trim();
      expect(await devices.clientAuth(token).authenticate()).toMatchObject({
        ok: true,
        value: { origin, verifiedOwnerChannel: false, actor: { via: name } },
      });
      expect(JSON.stringify({ calls, lines })).not.toContain(token);
      return { file, token };
    }

    expect(await connect("claude", "desk-reader")).toBe(0);
    const reader = await checkLogin("desk-reader", "mcp-read");
    const flags = ["--env", `FACTORY_HOME=${home}`, "--env", "FACTORY_PORT=8190"];
    const server = ["--", join(home, "factory"), "mcp"];
    expect(calls[0]).toEqual({
      program: join(home, "claude"),
      args: [
        "mcp",
        "add",
        "--scope",
        "user",
        "--transport",
        "stdio",
        "desk-reader",
        ...flags,
        "--env",
        `FACTORY_TOKEN_FILE=${reader.file}`,
        ...server,
      ],
    });

    expect(await connect("codex", "desk-agent", "--takeover")).toBe(0);
    const agent = await checkLogin("desk-agent", "mcp-takeover");
    expect(calls[1]).toEqual({
      program: join(home, "codex"),
      args: ["mcp", "add", "desk-agent", ...flags, "--env", `FACTORY_TOKEN_FILE=${agent.file}`, ...server],
    });
    expect(await connect("config", "desk-reader", "--takeover")).toBe(1);
    expect(await checkLogin("desk-reader", "mcp-read")).toEqual(reader);
    expect(
      await factoryCommand(["mcp", "connect", "config", "extra"], { ...env, FACTORY_TOKEN_FILE: reader.file }, system),
    ).toBe(1);
    expect(await devices.list()).toHaveLength(3);

    registrationFails = true;
    expect(await connect("codex", "third")).toBe(1);
    expect(lines.at(-1)).toContain("factory mcp connect config third");
    const third = await checkLogin("third", "mcp-read");
    expect(await connect("config", "third")).toBe(0);
    expect(await devices.clientAuth(third.token).authenticate()).toMatchObject({ ok: false });
    await checkLogin("third", "mcp-read");
    expect(JSON.parse(lines.at(-1) ?? "")).toEqual({
      mcpServers: {
        third: {
          command: join(home, "factory"),
          args: ["mcp"],
          env: { FACTORY_HOME: home, FACTORY_PORT: "8190", FACTORY_TOKEN_FILE: third.file },
        },
      },
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
