import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import { bindClientAuth, hash } from "./auth.ts";

export { bindClientAuth };

// The server supplies a permission-checked atomic file store for this root.
interface Files {
  health(): Promise<{ status: string }>;
  get(name: string): Promise<{ ok: true; value: { reveal(): Uint8Array } } | { ok: false }>;
  put(name: string, value: string): Promise<{ ok: boolean }>;
}

interface Device {
  readonly device: string;
  readonly digest: string;
  readonly expiresAt: number;
  readonly revoked: boolean;
  readonly principal: ClientPrincipal;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const FILE = "logins";
const MAX_BYTES = 1024 * 1024;
const LIFETIME = 30 * 24 * 60 * 60 * 1000;

function fail(): never {
  throw new Error("Login operation failed");
}

function valid(value: unknown): value is Device {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 5 &&
    "device" in value &&
    typeof value.device === "string" &&
    NAME.test(value.device) &&
    "digest" in value &&
    typeof value.digest === "string" &&
    /^[0-9a-f]{64}$/.test(value.digest) &&
    "expiresAt" in value &&
    typeof value.expiresAt === "number" &&
    Number.isSafeInteger(value.expiresAt) &&
    value.expiresAt > 0 &&
    "revoked" in value &&
    typeof value.revoked === "boolean" &&
    "principal" in value &&
    validateClientPrincipal(value.principal)
  );
}

// Detect accidental damage even when a changed value still parses as a valid field.
function encode(devices: Device[]) {
  const checksum = hash(JSON.stringify(devices)).toString("hex");
  return JSON.stringify({ devices, checksum });
}

function decode(text: string): Device[] {
  try {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || !("devices" in data) || !Array.isArray(data.devices)) return fail();
    const devices: unknown[] = data.devices;
    if (!devices.every(valid) || !devices.length || encode(devices) !== text) return fail();
    if (
      new Set(devices.map((d) => d.device)).size !== devices.length ||
      new Set(devices.map((d) => d.digest)).size !== devices.length ||
      new Set(devices.map((d) => d.principal.actor.instanceId)).size !== 1
    )
      return fail();
    return devices;
  } catch {
    // Syntax errors can include the input.
    return fail();
  }
}

function issuePrincipal(instanceId: string, via?: string): ClientPrincipal {
  const session = { kind: "client", accountId: "owner", clientId: randomUUID(), sessionId: randomUUID() } as const;
  if (via !== undefined) {
    return {
      ...session,
      principalScopeId: session.clientId,
      origin: "connector",
      verifiedOwnerChannel: false,
      actor: { instanceId, kind: "client", actorId: session.clientId, onBehalfOf: "owner", via },
    };
  }
  return {
    ...session,
    principalScopeId: "owner",
    origin: "human",
    verifiedOwnerChannel: true,
    channel: "api",
    actor: { instanceId, kind: "human", actorId: "owner" },
  };
}

export function deviceLogins(root: string, files: (options: { root: string }) => Files, now = Date.now) {
  async function read(store: Files, initialize = false): Promise<Device[]> {
    const path = join(root, FILE);
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_BYTES) return fail();
    } catch (error) {
      if (initialize && error instanceof Error && "code" in error && error.code === "ENOENT") return [];
      return fail();
    }
    const result = await store.get(FILE);
    if (!result.ok) return fail();
    return decode(Buffer.from(result.value.reveal()).toString("utf8"));
  }

  // One writer across processes. Readers see either complete snapshot without taking a lock.
  async function update<T>(initialize: boolean, change: (devices: Device[]) => T): Promise<T> {
    const store = files({ root });
    if ((await store.health()).status !== "ok") return fail();
    const lock = join(root, ".writer");
    await mkdir(lock, { mode: 0o700 });
    try {
      const devices = await read(store, initialize);
      const result = change(devices);
      const text = encode(devices);
      if (Buffer.byteLength(text) > MAX_BYTES || !(await store.put(FILE, text)).ok) return fail();
      return result;
    } finally {
      await rmdir(lock);
    }
  }

  const load = () => read(files({ root }));
  return {
    clientAuth: bindClientAuth(load, now),
    async create(device: string, via?: string) {
      if (!NAME.test(device) || (via !== undefined && !NAME.test(via))) return fail();
      return update(true, (devices) => {
        const index = devices.findIndex((d) => d.device === device);
        const prior = devices[index]?.principal;
        if (prior && via !== undefined && prior.actor.via !== via) return fail();
        const principal = prior
          ? { ...prior, sessionId: randomUUID() }
          : issuePrincipal(devices[0]?.principal.actor.instanceId ?? randomUUID(), via);
        const time = now();
        if (!Number.isSafeInteger(time + LIFETIME) || time < 0) return fail();
        let credential = randomBytes(32).toString("base64url");
        const digest = hash(credential).toString("hex");
        devices[index < 0 ? devices.length : index] = {
          device,
          principal,
          digest,
          expiresAt: time + LIFETIME,
          revoked: false,
        };
        return () => {
          if (!credential) return fail();
          const token = credential;
          credential = "";
          return token;
        };
      });
    },
    async list() {
      return (await load()).map(({ device, expiresAt, revoked, principal }) => ({
        device,
        expiresAt,
        revoked,
        ...(principal.actor.via && { via: principal.actor.via }),
      }));
    },
    async revoke(device: string) {
      await update(false, (devices) => {
        const index = devices.findIndex((d) => d.device === device);
        const current = devices[index];
        if (!current) return fail();
        devices[index] = { ...current, revoked: true };
      });
    },
  };
}
