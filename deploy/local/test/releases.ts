// Board releases as GitHub publishes them, with its answers replaced.
import { afterEach, expect, mock, spyOn } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { installBoard } from "../board.ts";

afterEach(() => {
  mock.restore();
});

export function releases(home: string) {
  const web = join(home, "clients/web");
  const current = () => readlinkSync(join(web, "current"));
  const app = join(home, "app");
  mkdirSync(join(app, "page"), { recursive: true });
  writeFileSync(join(app, "page/index.html"), "board");
  const archive = (version: string, changes = {}, program = `console.log("${version}")`) => {
    const manifest = { client: "web", version, start: 1, contract: "1.0.0", program: "main.js", ...changes };
    writeFileSync(join(app, "factory-client.json"), JSON.stringify(manifest));
    writeFileSync(join(app, "main.js"), program);
    return execFileSync("tar", ["--format=ustar", "-cf", "-", "-C", app, "main.js", "factory-client.json", "page"]);
  };
  /** Replaces GitHub's answers, and notes each address that was asked. */
  const serve = (version: string, tar: Buffer, correct = true, release = `tags/v${version}`) => {
    const bytes = gzipSync(tar);
    const digest = `sha256:${createHash("sha256")
      .update(correct ? bytes : "other")
      .digest("hex")}`;
    const name = `factory-web-${version}.tgz`;
    const tag = `v${version}`;
    const asked: string[] = [];
    spyOn(globalThis, "fetch").mockImplementation(async (url: string) => {
      asked.push(url);
      if (url === `https://api.github.com/repos/acharapakha/factory-web/releases/${release}`)
        return Response.json({ tag_name: tag, assets: [{ name, digest }] });
      expect(url).toBe(`https://github.com/acharapakha/factory-web/releases/download/${tag}/${name}`);
      return new Response(bytes);
    });
    return asked;
  };
  const publish = (version: string, tar: Buffer, correct = true) => {
    serve(version, tar, correct);
    return installBoard(home, version);
  };
  const newest = (version: string, tar: Buffer, correct = true) => serve(version, tar, correct, "latest");
  return { web, app, archive, current, publish, newest };
}
