import { expect } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import { PROGRAM_LIMIT_MS } from "./programs.ts";
import "@acharapakha/factory-testkit/leftovers";

export interface Call {
  readonly caller: ClientPrincipal;
  readonly operation: string;
  readonly input: object;
  readonly path: { readonly projectId: string; readonly id: string };
}
/** What a handler returned, or the code of the problem it threw. Without either, it found nothing for the caller. */
export type Outcome = { readonly value?: { readonly disposition?: string }; readonly code?: string };

/**
 * Calls handlers without the HTTP service in front of them, so its list of operations can't be what refuses.
 * They are the app's own, so they run in their own process. `bindings` is the code that makes them from `db`, the
 * database as the service opens it, and `owner`.
 */
export async function callHandlers(
  imports: string,
  bindings: string,
  owner: ActorRef,
  calls: readonly Call[],
): Promise<Outcome[]> {
  const code = `
    import { openRepositories } from "@acharapakha/factory-platform-db";
    import { chatReach } from "./src/bindings/chat-login.ts";
    ${imports}
    process.once("message", async ({ owner, calls }) => {
      const opened = openRepositories({
        host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory", max: 2,
        password: { revealText: () => process.env.FACTORY_APP_PASSWORD }, ready: { open: true },
      });
      const db = chatReach(opened, async () => owner);
      const handlers = new Map(${bindings});
      const outcomes = [];
      for (const { caller, operation, input, path } of calls) {
        const handler = handlers.get(operation);
        if (!handler) throw new Error("no handler for " + operation);
        outcomes.push(await handler(caller, input, path).then((value) => ({ value }), (error) => {
          if (typeof error.code !== "string") throw error;
          return { code: error.code };
        }));
      }
      await opened.close();
      process.send(outcomes, () => process.disconnect());
    });
  `;
  const { POSTGRES_PORT, FACTORY_APP_PASSWORD } = process.env;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../../", import.meta.url),
    env: { POSTGRES_PORT, FACTORY_APP_PASSWORD },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    timeout: PROGRAM_LIMIT_MS,
  });
  const closed = once(child, "close");
  child.send({ owner, calls });
  const [outcomes]: unknown[] = await Promise.race([once(child, "message"), closed]);
  await closed;
  if (!Array.isArray(outcomes)) expect.unreachable("the handlers answered nothing");
  return outcomes;
}
