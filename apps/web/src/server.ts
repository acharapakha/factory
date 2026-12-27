import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { ReadFailed } from "./reads.ts";
import { SESSION_MS, type sessions } from "./sessions.ts";

export const HOST = "factory.localhost";
/** A second name of this machine would be a second site to the browser, with another cookie. */
export const addressOf = (port: number) => `http://${HOST}:${port}`;

export interface PageFile {
  readonly type: string;
  readonly bytes: Uint8Array;
}
export interface BoardServer {
  readonly port: number;
  /** The files of the built page by path. `/` is the page itself. */
  readonly files: ReadonlyMap<string, PageFile>;
  readonly sessions: ReturnType<typeof sessions>;
  readonly reads: {
    readonly board: () => Promise<object>;
    readonly approval: (id: string) => Promise<object>;
    readonly usage: (itemId: string) => Promise<object>;
    readonly queue: (askNow: boolean) => Promise<object>;
  };
}

const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const SESSION_BYTES = 1024;
/** Any program that serves another port of the same name gets the cookie. This value it never sees. */
const KEY_HEADER = "x-board-key";
/** The reads about one thing. The end has the shape of an ID in the factory's contracts. */
const ONE = /^\/data\/(approvals|usage)\/([A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$/;

const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
/**
 * Every text that the page gets, with each sign written out that a browser hides, that ends a line or that turns a text
 * around. So a file's name can't look like another one. A text of several lines is sent as a list of them.
 */
const written = (body: object): string =>
  JSON.stringify(body, (_, value: unknown) =>
    typeof value === "string"
      ? value.replace(UNSEEN, (sign) => `\\u{${sign.codePointAt(0)?.toString(16) ?? ""}}`)
      : value,
  );

async function sessionBody(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > SESSION_BYTES) return undefined;
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
    return body && typeof body === "object" && !Array.isArray(body) ? body : undefined;
  } catch {
    return undefined;
  }
}

/** Serves the page and its reads. It knows no path that changes the factory, and never sends the factory's login. */
function answer({ port, files, sessions, reads }: BoardServer) {
  const paths = new Map([
    ["/data/board", reads.board],
    ["/data/queue", () => reads.queue(false)],
    ["/data/queue/now", () => reads.queue(true)],
  ]);
  // Cookies don't keep ports apart, and two factories can run side by side.
  const cookie = `board-${port}`;
  const sessionOf = ({ headers }: IncomingMessage) =>
    headers.cookie
      ?.split("; ")
      .find((each) => each.startsWith(`${cookie}=`))
      ?.slice(cookie.length + 1);

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const say = (status: number, body: object, headers: Record<string, string> = {}) => {
      response.writeHead(status, { ...HEADERS, "Content-Type": "application/json", ...headers });
      response.end(written(body));
    };
    const { method, url: path, headers } = request;
    // Another site can point a name of its own at this machine. Its pages then have another Host.
    if (headers.host !== `${HOST}:${port}`) return say(421, { problem: "other_host" });
    const ownPage = headers["sec-fetch-site"] === "same-origin";

    const header = headers[KEY_HEADER];
    const key = typeof header === "string" ? header : undefined;
    if (path === "/login" || path === "/logout") {
      if (method !== "POST") return say(405, { problem: "method" }, { Allow: "POST" });
      if (!ownPage || headers.origin !== addressOf(port) || headers["content-type"] !== "application/json")
        return say(403, { problem: "other_page" });
      const body = await sessionBody(request);
      if (path === "/logout") {
        if (!body || Object.keys(body).length) return say(400, { problem: "bad_request" }, { Connection: "close" });
        if (!sessions.leave(sessionOf(request), key)) return say(401, { problem: "signed_out" });
        return say(200, {}, { "Set-Cookie": `${cookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
      }
      const code = body?.code;
      if (typeof code !== "string") return say(400, { problem: "wrong_code" }, { Connection: "close" });
      const entry = sessions.enter(code);
      if (!entry.ok) return say(403, { problem: entry.problem });
      const age = SESSION_MS / 1000;
      return say(
        200,
        { key: entry.key },
        { "Set-Cookie": `${cookie}=${entry.session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` },
      );
    }
    if (method !== "GET") return say(405, { problem: "method" }, { Allow: "GET" });
    const [, kind, id] = ONE.exec(path ?? "") ?? [];
    const read =
      id === undefined ? paths.get(path ?? "") : () => (kind === "usage" ? reads.usage(id) : reads.approval(id));
    if (read) {
      if (!ownPage) return say(403, { problem: "other_page" });
      if (!sessions.knows(sessionOf(request), key)) return say(401, { problem: "signed_out" });
      try {
        return say(200, await read());
      } catch (error) {
        if (error instanceof ReadFailed) return say(502, { problem: error.problem });
        throw error;
      }
    }
    const file = files.get(path ?? "");
    if (!file) return say(404, { problem: "not_found" });
    response.writeHead(200, { ...HEADERS, "Content-Type": file.type });
    response.end(file.bytes);
  };
}

const listen = (server: Server, port: number, host: string) =>
  new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => {
      server.off("error", fail);
      done();
    });
  });

/** Listens on this machine only, on both of its loopback addresses: a browser may try either one first. */
export async function serveBoard(board: BoardServer): Promise<() => Promise<void>> {
  const handle = answer(board);
  const servers = ["127.0.0.1", "::1"].map((host) => ({
    host,
    server: createServer((request, response) => {
      handle(request, response).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : "A request failed");
        if (!response.headersSent) response.writeHead(500, HEADERS);
        response.end();
      });
    }),
  }));
  const stop = async () => {
    for (const { server } of servers) {
      server.close();
      server.closeAllConnections();
    }
  };
  for (const { host, server } of servers)
    try {
      await listen(server, board.port, host);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      // Some machines have no second loopback address. Then no other program can sit there, either.
      if (host === "::1" && (code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT")) continue;
      await stop();
      throw code === "EADDRINUSE" ? new Error(`Another program uses port ${board.port} of ${host}`) : error;
    }
  return stop;
}
