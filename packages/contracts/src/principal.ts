import type { ActorRef } from "../generated/types/common/ActorRef.ts";
import type { Id } from "../generated/types/common/Id.ts";
import { validateActorRef, validateId } from "../generated/validators/common.js";

export const OWNER_CHANNELS = Object.freeze(["cli", "web", "macos", "ios", "api"] as const);
type ClientOrigin = "human" | "run" | "connector";
type ClientActor = Readonly<ActorRef> & { readonly kind: Exclude<ActorRef["kind"], "run"> };
type ChatActor = Readonly<ActorRef> & { readonly kind: "client"; readonly onBehalfOf: Id; readonly via: Id };

type DelegatedClient<Origin> = Readonly<{
  actor: ChatActor;
  origin: Origin;
  verifiedOwnerChannel: false;
  channel?: never;
}>;

/** Identity established by a client verifier. Verified authorship grants no permissions. */
export type ClientPrincipal = Readonly<{
  kind: "client";
  principalScopeId: Id;
  sessionId: Id;
  accountId: Id;
  clientId: Id;
}> &
  (
    | Readonly<{
        actor: ClientActor & { readonly kind: "human"; readonly onBehalfOf?: never; readonly via?: never };
        origin: "human";
        verifiedOwnerChannel: true;
        channel: (typeof OWNER_CHANNELS)[number];
      }>
    | Readonly<{
        actor: ClientActor;
        origin: ClientOrigin;
        verifiedOwnerChannel: false;
        channel?: never;
      }>
    | DelegatedClient<"chat">
    | DelegatedClient<"takeover" | "mcp-read" | "mcp-takeover">
  );

function hasKeys(value: object, keys: readonly string[]): boolean {
  return Reflect.ownKeys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

const clientKeys = [
  "kind",
  "actor",
  "principalScopeId",
  "sessionId",
  "accountId",
  "clientId",
  "origin",
  "verifiedOwnerChannel",
];

/** Checks the shape of an already authenticated identity before it is handed to consumers. */
export function validateClientPrincipal(value: unknown): value is ClientPrincipal {
  if (
    value === null ||
    typeof value !== "object" ||
    !("kind" in value && value.kind === "client") ||
    !("actor" in value && validateActorRef(value.actor)) ||
    value.actor.kind === "run" ||
    !("principalScopeId" in value && validateId(value.principalScopeId)) ||
    !("sessionId" in value && validateId(value.sessionId)) ||
    !("accountId" in value && validateId(value.accountId)) ||
    !("clientId" in value && validateId(value.clientId)) ||
    !("origin" in value) ||
    !("verifiedOwnerChannel" in value)
  ) {
    return false;
  }

  if (value.verifiedOwnerChannel === false) {
    const { actor, origin } = value;
    const delegated =
      actor.kind === "client" &&
      actor.onBehalfOf !== undefined &&
      actor.via !== undefined &&
      (origin === "chat" ||
        ((origin === "takeover" || origin === "mcp-read" || origin === "mcp-takeover") &&
          /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(actor.via)));
    return (
      (delegated || origin === "human" || origin === "run" || origin === "connector") && hasKeys(value, clientKeys)
    );
  }
  return (
    value.verifiedOwnerChannel === true &&
    value.origin === "human" &&
    value.actor.kind === "human" &&
    !("onBehalfOf" in value.actor) &&
    !("via" in value.actor) &&
    "channel" in value &&
    OWNER_CHANNELS.some((channel) => channel === value.channel) &&
    hasKeys(value, [...clientKeys, "channel"])
  );
}
