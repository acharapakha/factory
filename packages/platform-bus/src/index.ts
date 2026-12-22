import { type Id, type ProjectId, validateWakeMessage } from "@acharapakha/factory-contracts";
import { extractTraceContext, injectTraceContext, withSpan } from "@acharapakha/factory-platform-otel";
import { parseCreds } from "@nats-io/jwt";
import { connect, credsAuthenticator, headers, type Msg } from "@nats-io/transport-node";

export interface Secret {
  revealText(): string;
}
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

/** Opens the bus of one project. The credential signs the topics it may use. */
export async function connectBus({ servers, credentials, identity }: BusConfig) {
  const { projectId, account, user } = identity;
  const creds = new TextEncoder().encode(credentials.revealText());
  const { uc, aid } = await parseCreds(creds).catch(() => {
    throw new Error("Invalid bus credentials");
  });
  if (uc.sub !== user || aid !== account) throw new Error("Unexpected bus identity");

  const nc = await connect({ servers, authenticator: credsAuthenticator(creds), maxReconnectAttempts: -1 });
  // The broker names the account it bound before it handles a subscription. The client clears
  // this on disconnect, so checking it on each message also covers its automatic resubscription.
  const verified = () => {
    const info = nc.info;
    return info !== undefined && "remote_account" in info && info.remote_account === account;
  };
  if (!(await nc.flush().then(verified, () => false))) {
    await nc.close();
    throw new Error("Bus account not verified");
  }
  void (async () => {
    for await (const { type } of nc.status()) {
      if (type !== "reconnect") continue;
      // A failed flush means another disconnect, which gets its own check.
      const answered = await nc.flush().then(
        () => true,
        () => false,
      );
      if (answered && !verified()) await nc.close();
    }
  })();

  function permit(allowed: readonly string[] | undefined, topic: string) {
    const subject = `wake.${topic}`;
    if (!allowed?.includes(subject)) throw new Error("Wake topic not permitted");
    if (!verified()) throw new Error("Bus unavailable");
    return subject;
  }
  function valid(msg: Msg, topic: string) {
    if (msg.reply) return false;
    if (msg.headers) {
      const traceparent = msg.headers.get("traceparent");
      if (msg.headers.keys().length !== 1 || !extractTraceContext({ traceparent })) return false;
    }
    try {
      const wake: unknown = msg.json();
      return validateWakeMessage(wake) && wake.topic === topic && wake.projectId === projectId;
    } catch {
      return false;
    }
  }

  return {
    /** Resolves when the bus stops for good, such as after a rotation. Open a new one to continue. */
    closed: nc.closed().then(() => {}),
    /** Resolves once the broker has processed the wake. */
    async publishWake(topic: string, eventId?: Id) {
      const subject = permit(uc.nats.pub?.allow, topic);
      const wake = { projectId, topic, eventId };
      if (!validateWakeMessage(wake)) throw new Error("Invalid wake");
      await withSpan("bus.wake.publish", { projectId }, async () => {
        const trace = headers();
        const { traceparent } = injectTraceContext();
        if (traceparent) trace.set("traceparent", traceparent);
        nc.publish(subject, JSON.stringify(wake), traceparent ? { headers: trace } : {});
        await nc.flush();
      });
    },
    /** Calls `onWake` without content. The caller reads what changed from its own store. */
    async subscribeWake(topic: string, onWake: () => void | Promise<void>) {
      const subscription = nc.subscribe(permit(uc.nats.sub?.allow, topic), {
        callback(error, msg) {
          if (error) void nc.close();
          else if (verified()) {
            // The span records a failure. The next authorized read recovers the work.
            withSpan("bus.wake.handle", { projectId }, async (span) => {
              if (valid(msg, topic)) await onWake();
              else span.setErrorCode("invalid_request");
            }).catch(() => {});
          }
        },
      });
      try {
        await nc.flush();
      } catch (error) {
        subscription.unsubscribe();
        throw error;
      }
      return () => subscription.drain();
    },
    /** Stops new wakes, delivers those already received and closes the connection. */
    async drain() {
      // Draining needs the broker. An offline bus only closes.
      try {
        if (verified()) await nc.drain();
      } finally {
        await nc.close();
      }
    },
  };
}
