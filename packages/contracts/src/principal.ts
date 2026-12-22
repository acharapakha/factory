import type { ActorRef } from "../generated/types/common/ActorRef.ts";
import type { Id } from "../generated/types/common/Id.ts";
import { validateActorRef, validateId } from "../generated/validators/common.js";

const OWNER_CHANNELS = ["cli", "web", "macos", "ios", "api"] as const;
type ClientOrigin = "human" | "run" | "connector";
type ClientActor = Readonly<ActorRef> & { readonly kind: Exclude<ActorRef["kind"], "run"> };

/** Identity established by a client verifier. Verified authorship grants no permissions. */
export type ClientPrincipal = Readonly<{
  kind: "client";
  principalScopeId: Id;
  sessionId: Id;
}> &
  (
    | Readonly<{
        actor: ClientActor & { readonly kind: "human"; readonly onBehalfOf?: never };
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
  );

/** Run identity established by admission. The gateway holds the live run binding. */
export type RunPrincipal = Readonly<{
  kind: "run";
  actor: Readonly<ActorRef> & { readonly kind: "run" };
  principalScopeId: Id;
}>;

export type Principal = ClientPrincipal | RunPrincipal;

function hasKeys(value: object, keys: readonly string[]): boolean {
  return Reflect.ownKeys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isActor(value: unknown): value is ActorRef {
  if (!validateActorRef(value)) return false;
  const keys = ["instanceId", "actorId", "kind"];
  if (value.onBehalfOf !== undefined) keys.push("onBehalfOf");
  if (value.via !== undefined) keys.push("via");
  return hasKeys(value, keys);
}

const identityKeys = ["kind", "actor", "principalScopeId"];
const clientKeys = [...identityKeys, "sessionId", "origin", "verifiedOwnerChannel"];

/** Checks the shape of an already authenticated identity before it is handed to consumers. */
export function validatePrincipal(value: unknown): value is Principal {
  if (
    value === null ||
    typeof value !== "object" ||
    !("actor" in value && isActor(value.actor)) ||
    !("principalScopeId" in value && validateId(value.principalScopeId)) ||
    !("kind" in value)
  ) {
    return false;
  }
  if (value.kind === "run") return value.actor.kind === "run" && hasKeys(value, identityKeys);
  if (
    value.kind !== "client" ||
    value.actor.kind === "run" ||
    !("sessionId" in value && validateId(value.sessionId)) ||
    !("origin" in value) ||
    !("verifiedOwnerChannel" in value)
  ) {
    return false;
  }

  if (value.verifiedOwnerChannel === false) {
    return (
      (value.origin === "human" || value.origin === "run" || value.origin === "connector") && hasKeys(value, clientKeys)
    );
  }
  return (
    value.verifiedOwnerChannel === true &&
    value.origin === "human" &&
    value.actor.kind === "human" &&
    value.actor.onBehalfOf === undefined &&
    "channel" in value &&
    OWNER_CHANNELS.some((channel) => channel === value.channel) &&
    hasKeys(value, [...clientKeys, "channel"])
  );
}
