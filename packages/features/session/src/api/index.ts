import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { ActorRef } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { compile } from "@acharapakha/factory-domain/policy";
import {
  checkRunTokenBinding,
  type openRepositories,
  readMailbox,
  readRunEvidence,
  readRunSettings,
  readSettingsLayer,
  readTurnOrigin,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { ask, HOST_KEY, HOST_PATH, type HostQuestions, MAX_QUESTION_BYTES } from "../questions.ts";

export type { HostQuestions, StoredPolicy } from "../questions.ts";

export interface HostStoreOptions {
  readonly db: Pick<ReturnType<typeof openRepositories>, "resolveScope">;
  /** The service identity that opens a project. */
  readonly principal: ActorRef;
}

/**
 * Answers the session host's questions from PostgreSQL. Each answer first checks that the attempt that asks is still
 * the live one, and nothing is remembered between two. No answer writes.
 */
export function hostStore({ db, principal }: HostStoreOptions): HostQuestions {
  async function scopeOf(projectId: string) {
    const scope = await db.resolveScope(principal, projectId);
    if (!scope.ok) throw new StorageRefusal("scope_mismatch");
    return scope.value;
  }
  return {
    binding: async (request) => checkRunTokenBinding(await scopeOf(request.projectId), request),
    original: async (request) => readTurnOrigin(await scopeOf(request.projectId), request),
    async policy({ logicalTurn, fence }) {
      const { projectId } = logicalTurn;
      const context = await scopeOf(projectId);
      const { itemId, values } = await readRunSettings(context, fence);
      // The session keeps the settings it began with. This adds what the project has protected since.
      const layer = await readSettingsLayer(context, { layer: "project", subjectId: projectId });
      const added = layer?.values["policy.protected_paths"] ?? [];
      return {
        protectedPaths: [...compile(values, { hardDeny: [], protectedPaths: added }).protectedPaths],
        labels: await readRunEvidence(context, fence, ({ labels }) => ({ value: labels, labels })),
        branch: `factory/${itemId}`,
      };
    },
    async staged({ logicalTurn, fence }) {
      const { staged } = await readMailbox(await scopeOf(logicalTurn.projectId), { logicalTurn, fence });
      return staged.map(({ requestIdentity }) => requestIdentity);
    },
  };
}

const ADDRESS = "127.0.0.1";
/** Longest for the headers, for the whole request, and for an answer of the store. */
const LIMITS = { headers: 5_000, request: 10_000, answer: 10_000 };

async function questionOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) return undefined;
    size += chunk.length;
    if (size > MAX_QUESTION_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    return undefined;
  }
}

/**
 * Serves the questions on IPv4 loopback to the one caller that knows `key`. A refusal carries a code of the store or
 * nothing: a database message can quote stored values.
 */
export async function serveHostQuestions(host: HostQuestions, key: string, port = 0, limits = LIMITS) {
  if (!HOST_KEY.test(key)) throw new Error("The runner's key is not valid");
  const expected = Buffer.from(digestBytes(Buffer.from(key)));

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const reply = (status: number, body?: object) => {
      // An upload that was not read to its end can't share its connection with another question.
      if (!request.complete) response.setHeader("connection", "close");
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(body && JSON.stringify(body));
    };
    const { headers } = request;
    if (headers.origin !== undefined || headers.host !== `${ADDRESS}:${request.socket.localPort}`) return reply(403);
    const presented = /^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1] ?? "";
    if (!timingSafeEqual(Buffer.from(digestBytes(Buffer.from(presented))), expected)) return reply(401);
    if (request.method !== "POST" || !request.url?.startsWith(HOST_PATH)) return reply(404);
    if (Number(headers["content-length"]) > MAX_QUESTION_BYTES) return reply(413);
    const answer = ask(host, request.url.slice(HOST_PATH.length), await questionOf(request));
    if (!answer) return reply(400);
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(() => late.reject(new Error("The store did not answer in time")), limits.answer);
    try {
      // JSON has no `undefined`, so a turn without a batch is sent as `null`. A lost answer can't be mistaken for it.
      const value = await Promise.race([answer, late.promise]);
      reply(200, { answer: value ?? null });
    } catch (error) {
      if (error instanceof StorageRefusal) reply(409, { code: error.code });
      else reply(503);
    } finally {
      clearTimeout(timer);
    }
  }

  const server = createServer({
    headersTimeout: limits.headers,
    requestTimeout: limits.request,
    connectionsCheckingInterval: 1_000,
  });
  server.on("request", (request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, ADDRESS, resolve);
  });
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("No address for the runner's questions");
  return {
    url: `http://${ADDRESS}:${bound.port}`,
    async close() {
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      server.closeAllConnections();
      await closed.promise;
    },
  };
}
