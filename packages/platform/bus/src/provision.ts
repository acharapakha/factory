import { isDeepStrictEqual } from "node:util";
import { type ProjectId, validateWakeMessage } from "@acharapakha/factory-contracts";
import {
  type Account,
  createAccount as createKey,
  createUser,
  decode,
  encodeAccount,
  encodeUser,
  fmtCreds,
} from "@nats-io/jwt";
import { connect, credsAuthenticator } from "@nats-io/transport-node";
import type { BusIdentity } from "./index.ts";
import { PrivateText, type Secret } from "./secret.ts";

/** Public account data. `signingKey` is the public half of the seed that signs the project's users. */
export interface ProjectAccount {
  readonly projectId: ProjectId;
  readonly account: string;
  readonly revision: number;
  readonly signingKey: string;
}
/** Store both parts before pushing the account, so a retry finds the same one. */
export interface AccountKeys {
  readonly account: ProjectAccount;
  readonly signingSeed: Secret;
}
export interface BusAdmin {
  readonly servers: string;
  readonly systemCredentials: Secret;
  readonly operatorSigningSeed: Secret;
}

const encode = (text: string) => new TextEncoder().encode(text);
const revisionTag = "revision:";

// Wakes use neither JetStream nor sharing between accounts. A wake is a few identifiers.
const limits = {
  conn: 32,
  subs: 1024,
  payload: 1024,
  data: -1,
  leaf: 0,
  imports: 0,
  exports: 0,
  wildcards: false,
  disallow_bearer: true,
  mem_storage: 0,
  disk_storage: 0,
  streams: 0,
  consumer: 0,
};

function withNewKey(account: Omit<ProjectAccount, "signingKey">): AccountKeys {
  const key = createKey();
  return {
    account: { ...account, signingKey: key.getPublicKey() },
    signingSeed: new PrivateText(new TextDecoder().decode(key.getSeed())),
  };
}

export function createAccount(projectId: ProjectId): AccountKeys {
  // The operator signs the account and the signing key signs its users, so the identity seed is not kept.
  return withNewKey({ projectId, account: createKey().getPublicKey(), revision: 1 });
}

/** Pushing the result disconnects every user that the previous key signed. */
export function rotateAccount(account: ProjectAccount): AccountKeys {
  return withNewKey({ ...account, revision: account.revision + 1 });
}

/** Zero when the claims do not state exactly one valid revision. */
function revisionOf(tags: readonly string[] = []) {
  const [tag, ...others] = tags;
  return others.length === 0 && /^revision:[1-9]\d*$/.test(tag ?? "") ? Number(tag?.slice(revisionTag.length)) : 0;
}

/**
 * The broker cannot compare and set. Changes to one project's account must run one at a time,
 * or a rotation that lands between the read and the write is lost.
 */
export async function pushAccount(admin: BusAdmin, { projectId, account, revision, signingKey }: ProjectAccount) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Invalid account revision");
  const claims = { limits, signing_keys: [signingKey], tags: [`${revisionTag}${revision}`] };
  const token = await encodeAccount(projectId, account, claims, {
    signer: admin.operatorSigningSeed.revealText().trim(),
  });
  const nc = await connect({
    servers: admin.servers,
    authenticator: credsAuthenticator(encode(admin.systemCredentials.revealText())),
    reconnect: false,
  });
  try {
    const stored = async () => (await nc.request(`$SYS.REQ.ACCOUNT.${account}.CLAIMS.LOOKUP`)).string();
    const existing = await stored();
    if (existing) {
      const { name, nats } = decode<Account>(existing);
      const current = revisionOf(nats.tags);
      const same = current === revision && isDeepStrictEqual(nats.signing_keys, [signingKey]);
      if (name !== projectId || !current || nats.signing_keys?.length !== 1 || !(current < revision || same)) {
        throw new Error("Account conflict");
      }
      if (same && isDeepStrictEqual(nats.limits, limits)) return;
    }
    await nc.request("$SYS.REQ.CLAIMS.UPDATE", token);
    if ((await stored()) !== token) throw new Error("Account not accepted");
  } finally {
    await nc.close();
  }
}

/** The API identity only receives wakes. The worker identity also publishes them. */
export async function issueCredentials(
  { account: { projectId, account }, signingSeed }: AccountKeys,
  service: "api" | "worker",
  topics: readonly string[],
): Promise<{ credentials: Secret; identity: BusIdentity }> {
  // An empty allow list would permit every subject.
  if (topics.length === 0 || !topics.every((topic) => validateWakeMessage({ projectId, topic }))) {
    throw new Error("Invalid wake topics");
  }
  const wakes = { allow: topics.map((topic) => `wake.${topic}`), deny: ["$SYS.>"] };
  const user = createUser();
  const permissions = { sub: wakes, pub: service === "worker" ? wakes : { deny: [">", "$SYS.>"] } };
  const token = await encodeUser(service, user, account, permissions, { signer: signingSeed.revealText() });
  return {
    credentials: new PrivateText(new TextDecoder().decode(fmtCreds(token, user))),
    identity: { projectId, account, user: user.getPublicKey() },
  };
}
