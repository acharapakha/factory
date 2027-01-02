import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import { bindClientAuth, DIGEST, hash } from "./auth.ts";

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
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly revoked: boolean;
  readonly principal: ClientPrincipal;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const FILE = "logins";
const MAX_BYTES = 1024 * 1024;
type McpOrigin = "mcp-read" | "mcp-takeover";
const mcpOrigin = (origin: ClientPrincipal["origin"]) =>
  origin === "mcp-read" || origin === "mcp-takeover" ? origin : undefined;

const LIFETIME = 30 * 24 * 60 * 60 * 1000;

export class LoginError extends Error {
  readonly code:
    | "folder"
    | "none"
    | "store"
    | "locked"
    | "clock"
    | "name"
    | "unknown"
    | "via"
    | "channel"
    | "changed"
    | "chats"
    | "takeover"
    | "mcp";

  constructor(code: LoginError["code"]) {
    super(code);
    this.code = code;
  }
}

function fail(code: LoginError["code"] = "store"): never {
  throw new LoginError(code);
}

function valid(value: unknown): value is Device {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 6 &&
    "device" in value &&
    typeof value.device === "string" &&
    NAME.test(value.device) &&
    "digest" in value &&
    typeof value.digest === "string" &&
    DIGEST.test(value.digest) &&
    "issuedAt" in value &&
    typeof value.issuedAt === "number" &&
    Number.isSafeInteger(value.issuedAt) &&
    value.issuedAt > 0 &&
    "expiresAt" in value &&
    typeof value.expiresAt === "number" &&
    Number.isSafeInteger(value.expiresAt) &&
    value.expiresAt === value.issuedAt + LIFETIME &&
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

function issuePrincipal(
  instanceId: string,
  via?: string,
  channel: ClientPrincipal["channel"] = "api",
  origin: "connector" | "chat" | "takeover" | McpOrigin = "connector",
): ClientPrincipal {
  const session = { kind: "client", accountId: "owner", clientId: randomUUID(), sessionId: randomUUID() } as const;
  if (via !== undefined) {
    return {
      ...session,
      principalScopeId: session.clientId,
      origin,
      verifiedOwnerChannel: false,
      actor: { instanceId, kind: "client", actorId: session.clientId, onBehalfOf: "owner", via },
    };
  }
  return {
    ...session,
    principalScopeId: "owner",
    origin: "human",
    verifiedOwnerChannel: true,
    channel,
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
    const bytes = result.value.reveal();
    if (bytes.byteLength > MAX_BYTES) return fail();
    return decode(Buffer.from(bytes).toString("utf8"));
  }

  // For the local commands. Authentication and owner() report a bad folder as they report any failed read.
  async function usableStore(): Promise<Files> {
    let store: Files;
    try {
      store = files({ root });
    } catch {
      // The file store throws on an unset or relative root, before there is a health to ask.
      return fail("folder");
    }
    if ((await store.health()).status !== "ok") return fail("folder");
    return store;
  }

  // One writer across processes. Readers see either complete snapshot without taking a lock.
  async function update<T>(change: (devices: Device[]) => T): Promise<T> {
    const store = await usableStore();
    const lock = join(root, ".writer");
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") return fail("locked");
      return fail();
    }
    try {
      const devices = await read(store, true);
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
    /** With `chats` the login is for the owner's chats. Its records name `device` as the one that acted. */
    async create(device: string, via?: string, channel?: string, chats = false, takeover = false, mcp?: McpOrigin) {
      if (!NAME.test(device) || (via !== undefined && !NAME.test(via))) return fail("name");
      if (
        channel !== undefined &&
        (via !== undefined || (channel !== "api" && channel !== "web" && channel !== "macos" && channel !== "ios"))
      )
        return fail("channel");
      if (chats && (via !== undefined || channel !== undefined)) return fail("chats");
      if (mcp && (takeover || chats || via !== undefined || channel !== undefined)) return fail("mcp");
      if (takeover && (chats || via !== undefined || channel !== undefined)) return fail("takeover");
      return update((devices) => {
        if ((takeover || mcp) && !devices.length) return fail("none");
        const index = devices.findIndex((d) => d.device === device);
        const prior = devices[index]?.principal;
        if (prior && mcpOrigin(prior.origin) !== mcp) return fail("mcp");
        if (prior && (prior.origin === "takeover") !== takeover) return fail("takeover");
        // Neither way: a chat's credential must never come to stand for more, nor another login's for a chat.
        if (prior && (chats || via !== undefined || channel !== undefined) && (prior.origin === "chat") !== chats)
          return fail("chats");
        if (prior && via !== undefined && prior.actor.via !== via) return fail("via");
        if (prior && channel !== undefined && prior.channel !== channel) return fail("changed");
        const time = now();
        if (
          !Number.isSafeInteger(time) ||
          time <= 0 ||
          !Number.isSafeInteger(time + LIFETIME) ||
          devices.some((d) => time < d.issuedAt)
        )
          return fail("clock");
        const principal = prior
          ? { ...prior, sessionId: randomUUID() }
          : issuePrincipal(
              devices[0]?.principal.actor.instanceId ?? randomUUID(),
              takeover || chats || mcp ? device : via,
              channel,
              mcp ?? (takeover ? "takeover" : chats ? "chat" : "connector"),
            );
        let credential = randomBytes(32).toString("base64url");
        const digest = hash(credential).toString("hex");
        devices[index < 0 ? devices.length : index] = {
          device,
          principal,
          digest,
          issuedAt: time,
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
    /** Whether the login that once authenticated as `principal` still counts, for a request that had to wait. */
    async stands(principal: ClientPrincipal): Promise<boolean> {
      const time = now();
      return (await load()).some(
        (d) => !d.revoked && d.issuedAt <= time && time < d.expiresAt && isDeepStrictEqual(d.principal, principal),
      );
    },
    /** The person every login of this installation belongs to, or undefined before the first login. */
    async owner(): Promise<ClientPrincipal["actor"] | undefined> {
      const [first] = await read(files({ root }), true);
      return first && { instanceId: first.principal.actor.instanceId, kind: "human", actorId: "owner" };
    },
    async list() {
      const devices = await read(await usableStore(), true);
      if (!devices.length) return fail("none");
      return devices.map(({ device, expiresAt, revoked, principal }) => ({
        device,
        expiresAt,
        revoked,
        ...(principal.verifiedOwnerChannel && { channel: principal.channel }),
        ...(principal.actor.via && { via: principal.actor.via }),
        ...(principal.origin === "chat" && { chats: true }),
        ...(principal.origin === "takeover" && { takeover: true }),
        ...(mcpOrigin(principal.origin) && { mcp: principal.origin === "mcp-takeover" ? "takeover" : "read" }),
      }));
    },
    async revoke(device: string, takeover = false, mcp?: McpOrigin) {
      if (!NAME.test(device)) return fail("name");
      await update((devices) => {
        if (!devices.length) return fail("none");
        const index = devices.findIndex((d) => d.device === device);
        const current = devices[index];
        if (!current) return fail("unknown");
        if (mcpOrigin(current.principal.origin) !== mcp) return fail("mcp");
        if ((current.principal.origin === "takeover") !== takeover) return fail("takeover");
        devices[index] = { ...current, revoked: true };
      });
    },
  };
}
