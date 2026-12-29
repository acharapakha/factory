import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { operator } from "../../../apps/api/src/bindings/logins.ts";
import { environmentBinding } from "../../../apps/cli/src/index.ts";
import { factoryRegistry } from "../../../apps/cli/src/verbs.ts";
import { deviceLogins } from "../../../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../../../packages/connectors/secrets-file/src/index.ts";
import { places, startLogins } from "../factory.ts";
import { freePorts } from "./free-ports.ts";

describe("client", () => {
  describe("", () => {
    let user: string;
    const servers: ReturnType<typeof createServer>[] = [];
    beforeEach(() => {
      user = realpathSync(mkdtempSync(join(tmpdir(), "factory-client-")));
    });
    afterEach(async () => {
      try {
        for (const server of servers.splice(0).reverse()) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          });
        }
      } finally {
        rmSync(user, { recursive: true, force: true });
      }
    });

    it("a start writes the address and a new owner login for the terminal, and prints no login", async () => {
      const at = places(join(user, ".factory"));
      mkdirSync(at.logins, { recursive: true, mode: 0o700 });
      const file = join(at.home, "client.json");
      const port = await freePorts(1);
      const lines: string[] = [];
      const devices = deviceLogins(at.logins, fileSecretStore);
      const login = async (args: string[]) => {
        let output = "";
        await operator(args, {
          devices,
          token: "",
          write: (text) => {
            output += text;
          },
        });
        return output.trim();
      };
      const start = async () => {
        const given = await startLogins(
          at,
          { FACTORY_PORT: String(port) },
          (line) => lines.push(line),
          true,
          async (_file, args) => login(args.slice(1)),
        );
        const written: { url: string; token: string } = JSON.parse(readFileSync(file, "utf8"));
        expect(Object.keys(written)).toStrictEqual(["url", "token"]);
        expect(written.url).toBe(`http://127.0.0.1:${port}`);
        expect(written.token).toMatch(/^[\w-]{43}$/);
        // The programs of the factory don't get the terminal's login.
        expect(!JSON.stringify(given).includes(written.token)).toBeTruthy();
        const { mode, ino } = statSync(file);
        expect(mode & 0o7777).toBe(0o600);
        return { ...written, ino };
      };
      const first = await start();
      chmodSync(file, 0o644);
      const second = await start();
      expect(second.token).not.toBe(first.token);
      // Another file took its place in one step, and nothing is left beside it.
      expect(second.ino).not.toBe(first.ino);
      expect(readdirSync(at.home).sort()).toStrictEqual(["client.json", "logins"]);

      const logins: { device: string; channel?: string; revoked: boolean }[] = JSON.parse(
        await login(["login", "list"]),
      );
      const terminal = logins.find(({ device }) => device === "factory-terminal");
      expect([terminal?.channel, terminal?.revoked]).toStrictEqual(["api", false]);

      // The command line finds the factory with nothing but the home folder.
      const asked: (string | undefined)[] = [];
      const server = createServer((req, res) => {
        if (req.url === "/versions") {
          const family = { family: "public", majors: [1], current: 1, deprecated: [] };
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify({ bootstrap: 1, families: [family] }));
        }
        asked.push(req.headers.authorization);
        res.writeHead(500).end();
      }).listen(port, "127.0.0.1");
      servers.push(server);
      await once(server, "listening");
      const stream = new PassThrough();
      let output = "";
      stream.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      const env = { HOME: user };
      await factoryRegistry(() => environmentBinding(env), { env }).run(["status", "item-1"], {
        input: new PassThrough(),
        out: stream,
        err: stream,
      });
      expect(asked.includes(`Bearer ${second.token}`), output).toBeTruthy();
      for (const { token } of [first, second]) expect(![output, ...lines].join("\n").includes(token)).toBeTruthy();
    });
  });
});
