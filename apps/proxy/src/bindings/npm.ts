import { request, type ServerResponse } from "node:http";
import type { Duplex, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { connect } from "node:tls";

export const npmHost = "npm.proxy.invalid";
const archive = /^(?:@[a-z\d][\w.-]*\/)?[a-z\d][\w.-]*\/-\/(?:@[a-z\d][\w.-]*\/)?[a-z\d][\w.+-]*\.tgz$/i;
const packageName = /^(?:@[a-z\d][\w.-]*(?:\/|%2f))?[a-z\d][\w.-]*$/i;
const invalid = () => new Error("Invalid npm response");
const maxMetadata = 4 * 1024 * 1024;

export type Download = { readonly path: string; readonly tarball: boolean };
export type NpmRegistry = { readonly url: string; readonly credential: string; readonly privateNetwork: boolean };

export function npmPath(path: string): Download | undefined {
  const relative = path.slice(1);
  if (!path.startsWith("/")) return;
  if (archive.test(relative)) return { path: relative, tarball: true };
  if (packageName.test(relative)) return { path: relative, tarball: false };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rewriteTarball(manifest: unknown, registry: string) {
  if (!object(manifest) || !object(manifest.dist) || manifest.dist.tarball === undefined) return;
  const { tarball } = manifest.dist;
  if (typeof tarball !== "string" || !tarball.startsWith(registry)) throw invalid();
  const path = tarball.slice(registry.length);
  if (!archive.test(path)) throw invalid();
  manifest.dist.tarball = `http://${npmHost}/${path}`;
}

/** Keep enough bytes to detect a reflected credential across chunk boundaries before releasing any of it. */
async function* checked(source: AsyncIterable<Buffer | string>, token: Buffer) {
  let tail = Buffer.alloc(0);
  for await (const chunk of source) {
    const bytes = Buffer.concat([tail, Buffer.from(chunk)]);
    if (bytes.includes(token)) throw invalid();
    const length = Math.max(0, bytes.length - token.length + 1);
    if (length) yield bytes.subarray(0, length);
    tail = bytes.subarray(length);
  }
  if (tail.length) yield tail;
}

export async function npmResponse(source: Readable, download: Download, registry: string, credential: string) {
  const bytes = checked(source, Buffer.from(credential));
  if (download.tarball) return bytes;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of bytes) {
    size += chunk.length;
    if (size > maxMetadata) throw invalid();
    chunks.push(chunk);
  }
  const metadata: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!object(metadata)) throw invalid();
  rewriteTarball(metadata, registry);
  if (object(metadata.versions))
    for (const version of Object.values(metadata.versions)) rewriteTarball(version, registry);
  const response = JSON.stringify(metadata);
  if (response.includes(credential)) throw invalid();
  return response;
}

function fail(response: ServerResponse, status = 502) {
  if (response.writableEnded) return;
  if (response.headersSent) return response.destroy();
  response.writeHead(status, { connection: "close", "content-type": "text/plain", "cache-control": "no-store" });
  response.end(
    status === 404 ? "Package not found." : "Check the npm registry URL, network and credential in the owner settings.",
  );
}

export function forwardNpm(
  target: Duplex,
  response: ServerResponse,
  download: Download,
  registry: NpmRegistry,
  credential: string,
) {
  const url = new URL(registry.url);
  // Only release the request after verifying the named registry's TLS certificate on the checked socket.
  const secure = connect({ socket: target, servername: url.hostname, rejectUnauthorized: true });
  secure.on("error", () => fail(response));
  secure.once("secureConnect", () => {
    const outgoing = request(
      {
        method: "GET",
        path: url.pathname + download.path,
        headers: {
          host: url.hostname,
          authorization: `Bearer ${credential}`,
          accept: download.tarball
            ? "application/octet-stream"
            : "application/vnd.npm.install-v1+json, application/json;q=0.8",
          "accept-encoding": "identity",
          connection: "close",
        },
        maxHeaderSize: 16 * 1024,
        createConnection: () => secure,
      },
      (upstream) => {
        const relay = async () => {
          if (upstream.statusCode !== 200 || (upstream.headers["content-encoding"] ?? "identity") !== "identity") {
            upstream.destroy();
            fail(response, upstream.statusCode === 404 ? 404 : 502);
            return;
          }
          const body = await npmResponse(upstream, download, registry.url, credential);
          response.writeHead(200, {
            connection: "close",
            "content-type": download.tarball ? "application/octet-stream" : "application/json",
            "cache-control": "no-store",
          });
          if (typeof body === "string") response.end(body);
          else await pipeline(body, response);
        };
        void relay().catch(() => fail(response));
      },
    );
    outgoing.on("error", () => fail(response));
    outgoing.end();
  });
}
