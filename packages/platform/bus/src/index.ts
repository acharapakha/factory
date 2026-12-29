import { type Id, type ProjectId, validateWakeMessage } from "@acharapakha/factory-contracts";
import { extractTraceContext, injectTraceContext, withSpan } from "@acharapakha/factory-platform/otel";
import { parseCreds } from "@nats-io/jwt";
import { connect, credsAuthenticator, headers, type Msg } from "@nats-io/transport-node";
import type { Secret } from "./secret.ts";

export type { Secret } from "./secret.ts";

/** Provisioned metadata, stored apart from the credentials. Each issued credential has its own user. */
export interface BusIdentity {
  readonly projectId: ProjectId;
  readonly account: string;
  readonly user: string;
}
export interface BusConfig {
  readonly servers: string;
  readonly credentials: Secret;
  readonly identity: BusIdentity;
}
export type Bus = Awaited<ReturnType<typeof connectBus>>;

type Connection = Awaited<ReturnType<typeof connect>>;
type Broker = Pick<Connection, "isClosed" | "publish" | "flush" | "drain" | "close" | "closed" | "reconnect"> & {
  info?: object | undefined;
  status(): AsyncIterable<{ type: string }>;
  subscribe(
    ...args: Parameters<Connection["subscribe"]>
  ): Pick<ReturnType<Connection["subscribe"]>, "unsubscribe" | "drain">;
};
/** Opens the bus of one project. The credential signs the topics it may use. */
export async function connectBus(
  { servers, credentials, identity }: BusConfig,
  open: (options: Parameters<typeof connect>[0]) => Promise<Broker> = connect,
) {
  const { projectId, account, user } = identity;
  const creds = new TextEncoder().encode(credentials.revealText());
  const { uc, aid } = await parseCreds(creds).catch(() => {
    throw new Error("Invalid bus credentials");
  });
  if (uc.sub !== user || aid !== account) throw new Error("Unexpected bus identity");

  const nc = await open({ servers, authenticator: credsAuthenticator(creds), maxReconnectAttempts: -1 });
  const status = nc.status();
  const closed = nc.closed().then(() => {});
  // The client abandons unanswered work when it closes. A plain race against `closed` would keep a
  // reaction for every wake until then, so finished work removes itself.
  const waiting = new Set<(error: Error) => void>();
  void closed.then(() => {
    for (const reject of waiting) reject(new Error("Bus unavailable"));
  });
  function settled(work: Promise<void>, signal?: AbortSignal) {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    // NATS has no per-flush cancellation. Disconnect to discard unanswered pings.
    const abort = () => {
      reject(signal?.reason);
      verified = false;
      void nc.reconnect().catch(() => {});
    };
    signal?.addEventListener("abort", abort, { once: true });
    waiting.add(reject);
    work.then(resolve, reject);
    return promise.finally(() => {
      signal?.removeEventListener("abort", abort);
      waiting.delete(reject);
    });
  }
  // The broker names the account it bound ahead of its answer to a flush.
  const confirmed = async () => {
    await settled(nc.flush());
    const info = nc.info;
    return info !== undefined && "remote_account" in info && info.remote_account === account;
  };
  // The client resubscribes on its own and keeps the old broker's details while offline, so only
  // this flag opens the bus.
  let verified = await confirmed().catch(() => false);
  if (!verified) {
    await nc.close();
    throw new Error("Bus account not verified");
  }
  const online = () => verified && !nc.isClosed();
  void (async () => {
    for await (const { type } of status) {
      if (type === "disconnect" || type === "close") verified = false;
      if (type !== "reconnect") continue;
      try {
        verified = await confirmed();
        if (!verified) await nc.close();
      } catch {
        // Another disconnect, which gets its own check.
      }
    }
  })();

  function permit(allowed: readonly string[] | undefined, topic: string) {
    const subject = `wake.${topic}`;
    if (!allowed?.includes(subject)) throw Object.assign(new Error("Wake topic not permitted"), { nonRetryable: true });
    if (!online()) throw new Error("Bus unavailable");
    return subject;
  }
  function valid(msg: Msg, topic: string) {
    if (msg.reply) return false;
    if (msg.headers) {
      const { code, description } = msg.headers;
      const [traceparent, ...others] = msg.headers.values("traceparent");
      if (code !== 0 || description || msg.headers.keys().length !== 1 || others.length > 0) return false;
      if (!extractTraceContext(traceparent === undefined ? {} : { traceparent })) return false;
    }
    try {
      const wake: unknown = msg.json();
      return validateWakeMessage(wake) && wake.topic === topic && wake.projectId === projectId;
    } catch {
      return false;
    }
  }

  let drained: Promise<void> | undefined;
  async function stop() {
    // Draining needs the broker. A bus that is or goes offline only closes.
    if (online()) await settled(nc.drain()).catch(() => {});
    await nc.close();
  }

  return {
    get projectId() {
      return projectId;
    },
    /** Resolves when the bus stops for good, such as after a rotation. Open a new one to continue. */
    closed,
    /** Resolves once the broker has processed the wake. */
    async publishWake(topic: string, eventId?: Id, signal?: AbortSignal) {
      signal?.throwIfAborted();
      const subject = permit(uc.nats.pub?.allow, topic);
      const wake = { projectId, topic, eventId };
      if (!validateWakeMessage(wake)) throw Object.assign(new Error("Invalid wake"), { nonRetryable: true });
      await withSpan("bus.wake.publish", { projectId }, async () => {
        const trace = headers();
        const { traceparent } = injectTraceContext();
        if (traceparent) trace.set("traceparent", traceparent);
        signal?.throwIfAborted();
        nc.publish(subject, JSON.stringify(wake), traceparent ? { headers: trace } : {});
        await settled(nc.flush(), signal);
      });
    },
    /** Calls `onWake` without content. The caller reads what changed from its own store. */
    async subscribeWake(topic: string, onWake: () => void | Promise<void>) {
      const subscription = nc.subscribe(permit(uc.nats.sub?.allow, topic), {
        callback(error, msg) {
          if (error) void nc.close();
          else if (online()) {
            // The span records a failure. The next authorized read recovers the work.
            withSpan("bus.wake.handle", { projectId }, async (span) => {
              if (valid(msg, topic)) await onWake();
              else span.setErrorCode("invalid_request");
            }).catch(() => {});
          }
        },
      });
      try {
        await settled(nc.flush());
      } catch (error) {
        subscription.unsubscribe();
        throw error;
      }
      return () => settled(subscription.drain());
    },
    /** Stops new wakes, delivers those already received and closes the connection. */
    drain() {
      drained ??= stop();
      return drained;
    },
  };
}

export { createAccount, issueCredentials, pushAccount, rotateAccount } from "./provision.ts";
