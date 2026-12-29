import { expect } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
export const START = Date.UTC(2026, 0, 1);
const READ_PERMS = {
  contents: "read",
  pull_requests: "read",
  checks: "read",
  statuses: "read",
  metadata: "read",
  administration: "read",
  repository_hooks: "read",
  actions: "read",
};

export type RouteHandler = (url: URL, request: Request) => Response | Promise<Response>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers });
}

export function createFactsHost(
  routes: Record<string, RouteHandler | Response>,
  options: {
    readonly owner?: string;
    readonly name?: string;
    readonly maxPages?: number;
    readonly failRenewal?: boolean;
    readonly now?: () => number;
  } = {},
) {
  const owner = options.owner ?? "acme";
  const name = options.name ?? "widget";
  const calls: string[] = [];
  let mints = 0;
  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: options.now ?? (() => START),
    ...(options.maxPages === undefined ? {} : { maxPages: options.maxPages }),
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      const url = new URL(request.url);
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "POST" && url.pathname === "/app/installations/34/access_tokens") {
        mints++;
        if (mints > 1 && options.failRenewal) return json({}, 404);
        return json(
          {
            token: `ghs_facts_canary_token_${mints}`,
            expires_at: new Date(START + 3_600_000).toISOString(),
            permissions: READ_PERMS,
            repository_selection: "selected",
            repositories: [{ full_name: `${owner}/${name}` }],
          },
          201,
        );
      }
      calls.push(`${request.method} ${url.pathname}${url.search}`);
      const exact = routes[`${url.pathname}${url.search}`] ?? routes[url.pathname];
      if (!exact) return json({ message: "Not Found" }, 404);
      return exact instanceof Response ? exact.clone() : exact(url, request);
    },
  });
  return { host, calls, repo: { owner, name } };
}

export function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}
