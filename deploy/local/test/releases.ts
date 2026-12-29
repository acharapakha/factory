// Board releases as GitHub publishes them, with its answers replaced.
import { expect, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import { readlinkSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { installBoard } from "../board.ts";

export const webRequests: { fetch: (...args: Parameters<typeof fetch>) => Promise<Response> } = globalThis;

export function releases(home: string, contractFile?: string) {
  const web = join(home, "clients/web");
  const current = () => readlinkSync(join(web, "current"));
  const archive = (version: string, changes = {}, link?: { name: string; target: string }) => {
    const manifest = { client: "web", version, start: 1, contract: "1.0.0", program: "main.js", ...changes };
    const entry = (name: string, body: string, linkTarget?: string) => {
      const bytes = Buffer.from(body);
      const header = Buffer.alloc(512);
      header.write(name);
      header.write(bytes.length.toString(8).padStart(11, "0"), 124);
      header.fill(32, 148, 156);
      header.write(linkTarget === undefined ? "0" : "2", 156);
      if (linkTarget !== undefined) header.write(linkTarget, 157);
      header.write(
        `${header
          .reduce((n, b) => n + b, 0)
          .toString(8)
          .padStart(6, "0")}\0 `,
        148,
      );
      return Buffer.concat([header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]);
    };
    return Buffer.concat([
      entry("main.js", version),
      entry("factory-client.json", JSON.stringify(manifest)),
      entry("page/index.html", "board"),
      ...(link ? [entry(link.name, "", link.target)] : []),
      Buffer.alloc(1024),
    ]);
  };
  /** Replaces GitHub's answers, and notes each address that was asked. */
  const serve = (
    version: string,
    tar: Buffer,
    correct = true,
    release = `tags/v${version}`,
    downloading?: () => Promise<void>,
  ) => {
    const bytes = gzipSync(tar);
    const digest = `sha256:${createHash("sha256")
      .update(correct ? bytes : "other")
      .digest("hex")}`;
    const name = `factory-web-${version}.tgz`;
    const tag = `v${version}`;
    const asked: string[] = [];
    spyOn(webRequests, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      asked.push(url);
      if (url === `https://api.github.com/repos/acharapakha/factory-web/releases/${release}`)
        return Response.json({ tag_name: tag, assets: [{ name, digest }] });
      expect(url).toBe(`https://github.com/acharapakha/factory-web/releases/download/${tag}/${name}`);
      await downloading?.();
      return new Response(bytes);
    });
    return asked;
  };
  const publish = (version: string, tar: Buffer, correct = true) => {
    serve(version, tar, correct);
    return installBoard(home, version, undefined, contractFile);
  };
  const newest = (version: string, tar: Buffer, correct = true, downloading?: () => Promise<void>) =>
    serve(version, tar, correct, "latest", downloading);
  return { web, archive, current, publish, newest, serve };
}
