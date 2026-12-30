import type { IncomingMessage } from "node:http";
import type { Readable } from "node:stream";
import { checkRules, validateContract, validateId } from "@acharapakha/factory-contracts";
import type { HttpOperation } from "@acharapakha/factory-contracts/operations";

export type HttpRequest = Readable &
  Pick<IncomingMessage, "headers" | "headersDistinct" | "trailers" | "method" | "url"> & {
    socket: Pick<IncomingMessage["socket"], "localAddress" | "localPort"> & { remoteAddress?: string | undefined };
  };

type Params = Readonly<Record<string, string>>;
type Input = { readonly value: unknown };

export interface StepUp {
  readonly challengeId: string;
  readonly proof: string;
}

const CHALLENGE = "factory-challenge-id";
const PROOF = "factory-step-up";

// The exported route metadata omits the step-up annotation.
const STEP_UP = new Map<string, "optional" | "required">([
  ["SubmitApprovalDecision", "optional"],
  ["VerifySettingsChallenge", "required"],
  ["VerifyInstanceSettingsChallenge", "required"],
]);

export function readStepUp(
  request: Pick<HttpRequest, "headersDistinct">,
  operation: string,
): { readonly stepUp?: StepUp } | undefined {
  const mode = STEP_UP.get(operation);
  const challenge = request.headersDistinct[CHALLENGE];
  const proofHeaders = request.headersDistinct[PROOF];
  if (!challenge && !proofHeaders) return mode === "required" ? undefined : {};
  if (!mode || challenge?.length !== 1 || proofHeaders?.length !== 1) return;
  const [challengeId] = challenge;
  const [proof] = proofHeaders;
  if (!validateId(challengeId) || proof === undefined || !/^[!-~]+$/.test(proof) || proof.includes(",")) return;
  return { stepUp: { challengeId, proof } };
}

const MAX_BODY_BYTES = 64 * 1024;
/** An own entry has at most 1 MiB, and JSON writes a line break or a quote with two characters. */
const MAX_OWN_BYTES = 2 * 1024 * 1024 + MAX_BODY_BYTES;
const integer = /^-?(?:0|[1-9]\d*)$/;
const callerHeaders = new Set([
  "actor",
  "actorid",
  "actorref",
  "principal",
  "principalid",
  "principalscope",
  "principalscopeid",
  "caller",
  "callerid",
  "accountid",
  "clientid",
  "sessionid",
  "onbehalfof",
  "channel",
  "verifiedownerchannel",
  "user",
  "userid",
]);
const callerContextHeaders = new Set(["account", "client", "session", "via", "origin"]);
const headerPrefix = /^(?:(?:x|factory|forwarded|remote)[-_])+/;

function claimsCaller(headers: IncomingMessage["headers"]): boolean {
  return Object.keys(headers).some((name) => {
    const field = name.replace(headerPrefix, "").replace(/[-_]/g, "");
    return callerHeaders.has(field) || (headerPrefix.test(name) && callerContextHeaders.has(field));
  });
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeCommand(
  input: Extract<NonNullable<HttpOperation["input"]>, { kind: "command" }>,
  value: unknown,
  params: Params,
) {
  if (
    !object(value) ||
    typeof value.commandId !== "string" ||
    value.schemaId !== input.schemaId ||
    Object.keys(value).some((key) => key !== "schemaId" && !input.fields.some(({ name }) => name === key))
  )
    return;
  const context = params.projectId === undefined ? {} : { projectId: params.projectId };
  for (const { name, schemaId, required } of input.fields) {
    if (!Object.hasOwn(value, name) && !required) continue;
    if (!Object.hasOwn(value, name) || !validateContract(schemaId, value[name], context).ok) return;
  }
  const { payload } = value;
  if (!object(payload) || input.targets.some((name) => payload[name] !== params[name])) return;
  if (input.matchCommandId && payload.commandId !== value.commandId) return;
  if (checkRules(value, context).length > 0) return;
  return { value };
}

function readBody(request: HttpRequest, timeout: number, limit: number): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = (body?: Buffer) => {
      clearTimeout(timer);
      request.off("data", data).off("end", end).off("close", close);
      request.pause();
      resolve(body);
    };
    const data = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) finish();
      else chunks.push(chunk);
    };
    const end = () => finish(Buffer.concat(chunks, size));
    const close = () => finish();
    const timer = setTimeout(close, timeout);
    request.on("data", data).once("end", end).once("close", close);
  });
}

function readQuery(
  input: Exclude<HttpOperation["input"], { kind: "command" | "json" }>,
  query: string | undefined,
  params: Params,
): Input | undefined {
  if (input === null) return query === undefined ? { value: undefined } : undefined;
  const entries = new URLSearchParams(query);
  if (input.kind === "fields") {
    const fields = new Map<string, string | number | undefined>();
    for (const field of input.fields) {
      if (field.in === "path") {
        fields.set(field.name, params[field.name]);
        continue;
      }
      const value = entries.get(field.name);
      if (value === null || entries.getAll(field.name).length !== 1) continue;
      entries.delete(field.name);
      fields.set(field.name, field.integer && integer.test(value) ? Number(value) : value);
    }
    const value = Object.fromEntries(fields);
    const context = params.projectId === undefined ? {} : { projectId: params.projectId };
    if (entries.size === 0 && validateContract(input.schemaId, value, context).ok) return { value };
    return;
  }
  const raw = entries.get(input.name);
  if (entries.size !== 1 || raw === null) return;
  if (input.choices.some((choice) => choice === raw)) return { value: { [input.name]: raw } };
}

export async function readInput(
  route: HttpOperation,
  params: Params,
  query: string | undefined,
  request: HttpRequest,
  response: { writeContinue(): void },
  timeout: number,
  stepUp: StepUp | undefined,
): Promise<Input | undefined> {
  if (claimsCaller(request.headers)) return;
  const { expect, "transfer-encoding": encoding, "content-length": length } = request.headers;
  const contentTypes = request.headersDistinct["content-type"];
  const { input } = route;
  if (input?.kind !== "command" && input?.kind !== "json") {
    if (expect !== undefined || encoding !== undefined || !/^0*$/.test(length ?? "")) return;
    return readQuery(input, query, params);
  }
  const limit = route.operationId === "AddOwn" ? MAX_OWN_BYTES : MAX_BODY_BYTES;
  if (
    query !== undefined ||
    contentTypes?.length !== 1 ||
    (expect !== undefined && expect.toLowerCase() !== "100-continue") ||
    (encoding !== undefined && encoding.toLowerCase() !== "chunked") ||
    (length !== undefined && (Number(length) === 0 || Number(length) > limit)) ||
    !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(contentTypes?.[0] ?? "")
  )
    return;

  if (expect !== undefined) response.writeContinue();
  const bytes = await readBody(request, timeout, limit);
  if (
    !bytes ||
    claimsCaller(request.trailers) ||
    request.trailers.authorization !== undefined ||
    request.trailers[CHALLENGE] !== undefined ||
    request.trailers[PROOF] !== undefined
  )
    return;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return;
  }
  if (stepUp && route.operationId === "SubmitApprovalDecision") {
    if (!object(value) || !object(value.payload) || value.payload.decision !== "approve") return;
  }
  if (input.kind === "json") {
    if (validateContract(input.schemaId, value).ok) return { value };
    return;
  }
  return decodeCommand(input, value, params);
}
