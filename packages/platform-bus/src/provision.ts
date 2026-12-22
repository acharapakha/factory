import { type ProjectId, validateWakeMessage } from "@acharapakha/factory-contracts";
import {
  type Account,
  createAccount as createKey,
  createUser,
  decode,
  encodeAccount,
  encodeUser,
  fmtCreds,
  fromSeed,
} from "@nats-io/jwt";
import { connect, credsAuthenticator } from "@nats-io/transport-node";
import type { BusIdentity, Secret } from "./index.ts";

/** The private record of a project account. Store it before pushing, so a retry finds the same account. */
export interface ProjectAccount {
  readonly projectId: ProjectId;
  readonly account: string;
  readonly revision: number;
  readonly signingSeed: string;
}
export interface BusAdmin {
  readonly servers: string;
  readonly systemCredentials: Secret;
  readonly operatorSigningSeed: Secret;
}

const encode = (text: string) => new TextEncoder().encode(text);
const signingSeed = () => new TextDecoder().decode(createKey().getSeed());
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

export function createAccount(projectId: ProjectId): ProjectAccount {
  // The operator signs the account and the signing key signs its users, so the identity seed is not kept.
  return { projectId, account: createKey().getPublicKey(), revision: 1, signingSeed: signingSeed() };
}

/** Pushing the result disconnects every user that the previous key signed. */
export function rotateAccount(account: ProjectAccount): ProjectAccount {
  return { ...account, revision: account.revision + 1, signingSeed: signingSeed() };
}

export async function pushAccount(admin: BusAdmin, { projectId, account, revision, signingSeed }: ProjectAccount) {
  const signingKey = fromSeed(encode(signingSeed)).getPublicKey();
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
      const current = Number(nats.tags?.find((tag) => tag.startsWith(revisionTag))?.slice(revisionTag.length));
      const same = current === revision && nats.signing_keys?.[0] === signingKey;
      if (name !== projectId || !(current < revision || same)) throw new Error("Account conflict");
    }
    await nc.request("$SYS.REQ.CLAIMS.UPDATE", token);
    if ((await stored()) !== token) throw new Error("Account not accepted");
  } finally {
    await nc.close();
  }
}

/** The API identity only receives wakes. The worker identity also publishes them. */
export async function issueCredentials(
  { projectId, account, signingSeed }: ProjectAccount,
  service: "api" | "worker",
  topics: readonly string[],
): Promise<{ credentials: string; identity: BusIdentity }> {
  // An empty allow list would permit every subject.
  if (topics.length === 0 || !topics.every((topic) => validateWakeMessage({ projectId, topic }))) {
    throw new Error("Invalid wake topics");
  }
  const wakes = { allow: topics.map((topic) => `wake.${topic}`), deny: ["$SYS.>"] };
  const user = createUser();
  const permissions = { sub: wakes, pub: service === "worker" ? wakes : { deny: [">", "$SYS.>"] } };
  const token = await encodeUser(service, user, account, permissions, { signer: signingSeed });
  return {
    credentials: new TextDecoder().decode(fmtCreds(token, user)),
    identity: { projectId, account, user: user.getPublicKey() },
  };
}
