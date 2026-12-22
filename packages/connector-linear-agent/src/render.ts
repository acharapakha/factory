// The exact text a write will carry, made and digested before approval, and compared again after the write.

import {
  MARKER_KEY,
  type RenderedWorkSourceFields,
  type RenderedWorkSourcePayload,
  type WorkSourceContentLabels,
  type WorkSourceEffectClass,
  type WorkSourceRenderDestination,
  type WorkSourceRenderFormat,
  type WorkSourceRenderPayload,
} from "@acharapakha/factory-ports/work-source";
import { isRecord } from "./agent.ts";
import { Fault, invalid } from "./fault.ts";

const KINDS: Readonly<Record<WorkSourceEffectClass, WorkSourceRenderPayload["kind"]>> = {
  work_source_create_issue: "create_issue",
  work_source_update_issue: "update_issue",
  work_source_update_status: "update_status",
  work_source_comment: "comment",
  work_source_create_relation: "create_relation",
};

const IMAGE = /!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g;
const LINK = /\[([^\]]*)\]\(([^)]*)\)/g;
const REFERENCE = /^\s*\[[^\]]+\]:.*$/gm;
const TAG = /<[^>]*>?/g;
const BARE_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()]+/gi;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const unsafe = (reason: string) => new Fault({ kind: "unsafe_content", reason });
const lines = (text: string) => text.replace(/\r\n?/g, "\n");

/** One spelling for Markdown that Linear stores differently: escapes, list signs, line ends and empty lines. */
export const sameText = (text: string): string =>
  lines(text)
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/^(\s*)[*+] /gm, "$1- ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();

export const hasMarker = (text: string, key: string): boolean => {
  const plain = sameText(text);
  return plain.includes(`<!-- factory:key=${key} -->`) || plain.includes(`[factory:key=${key}]`);
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (!isRecord(value)) return JSON.stringify(value) ?? "null";
  const entries = Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
  return `{${entries.join(",")}}`;
}
const bytesOf = (fields: RenderedWorkSourceFields) => new TextEncoder().encode(canonical(fields));

function linkAllowed(url: string, hosts: readonly string[] | undefined): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && (hosts === undefined || hosts.includes(hostname));
}

/** Text without images, HTML, link targets outside the allowed hosts, or control characters. */
function plainText(text: string, hosts: readonly string[] | undefined): string {
  return text
    .replace(CONTROL, "")
    .replace(IMAGE, "")
    .replace(REFERENCE, "")
    .replace(LINK, (_, label: string, url: string) => (linkAllowed(url, hosts) ? `${label} (${url})` : label))
    .replace(TAG, "")
    .replace(BARE_URL, (url) => (linkAllowed(url, hosts) ? url : ""))
    .trim();
}

function isUnsafe(text: string, hosts: readonly string[] | undefined): boolean {
  return (
    text.search(CONTROL) >= 0 ||
    text.search(IMAGE) >= 0 ||
    text.search(REFERENCE) >= 0 ||
    /<[^\s=]/.test(text) ||
    [...text.matchAll(LINK)].some(([, , url]) => !linkAllowed(url ?? "", hosts)) ||
    [...text.matchAll(BARE_URL)].some(([url]) => !linkAllowed(url, hosts))
  );
}

export function render(
  destination: WorkSourceRenderDestination,
  payload: WorkSourceRenderPayload,
  labels: WorkSourceContentLabels,
): RenderedWorkSourcePayload {
  if (typeof labels.untrusted !== "boolean" || typeof labels.sensitive !== "boolean") {
    throw invalid("labels", "untrusted and sensitive must be given");
  }
  if (KINDS[destination.effectClass] !== payload.kind) throw invalid("effectClass", "does not match the payload");
  if (destination.targetRef !== targetOf(payload)) throw invalid("targetRef", "does not match the payload");
  const markerKey = "markerKey" in payload ? payload.markerKey : undefined;
  if (markerKey !== undefined && !MARKER_KEY.test(markerKey)) throw invalid("markerKey", "is not a safe token");

  const guarded = labels.untrusted && labels.sensitive;
  const hosts = destination.allowedLinkHosts;
  let format: WorkSourceRenderFormat = destination.format ?? "markdown";
  let downgradedToPlain = false;

  const refuseMarker = (text: string) => {
    if (/factory:key=/i.test(sameText(text))) throw unsafe("the text holds a factory marker of its own");
  };
  const title = (raw: string): string => {
    refuseMarker(raw);
    const oneLine = (guarded ? plainText(raw, hosts) : raw).replace(/\s+/g, " ").trim();
    if (oneLine === "") throw unsafe("the title is empty");
    return oneLine;
  };
  const body = (raw: string): string => {
    refuseMarker(raw);
    let text = lines(raw);
    if (guarded && isUnsafe(text, hosts)) {
      if (destination.allowPlainFallback !== true) throw unsafe("the text holds HTML, an image or an outside link");
      text = plainText(text, hosts);
      format = "plain";
      downgradedToPlain = true;
    }
    if (markerKey === undefined) return text;
    const marker = format === "plain" ? `[factory:key=${markerKey}]` : `<!-- factory:key=${markerKey} -->`;
    return text === "" ? marker : `${text}\n\n${marker}`;
  };

  let renderedFields: RenderedWorkSourceFields = payload;
  if (payload.kind === "comment") {
    renderedFields = { ...payload, body: body(payload.body) };
  } else if (payload.kind === "create_issue") {
    renderedFields = {
      ...payload,
      title: title(payload.title),
      description: body(payload.description),
      ...(payload.labelIds !== undefined ? { labelIds: payload.labelIds.toSorted() } : {}),
    };
  } else if (payload.kind === "update_issue") {
    if (markerKey !== undefined && payload.description === undefined) {
      throw invalid("markerKey", "needs a description to be written in");
    }
    renderedFields = {
      ...payload,
      ...(payload.title !== undefined ? { title: title(payload.title) } : {}),
      ...(payload.description !== undefined ? { description: body(payload.description) } : {}),
      ...(payload.labelIds !== undefined ? { labelIds: payload.labelIds.toSorted() } : {}),
    };
  }
  const { effectClass, targetRef } = destination;
  return { effectClass, targetRef, renderedFields, bytes: bytesOf(renderedFields), format, downgradedToPlain };
}

const targetOf = (fields: RenderedWorkSourceFields): string =>
  fields.kind === "create_issue" ? fields.teamId : fields.issueId;

/** Returns the fields only if they are still the ones that were rendered, and of the expected kind. */
export function approved<K extends RenderedWorkSourceFields["kind"]>(
  rendered: RenderedWorkSourcePayload,
  ...kinds: readonly K[]
): Extract<RenderedWorkSourceFields, { readonly kind: K }> {
  const fields: RenderedWorkSourceFields = rendered.renderedFields;
  const isKind = (item: RenderedWorkSourceFields): item is Extract<RenderedWorkSourceFields, { readonly kind: K }> =>
    kinds.some((kind) => kind === item.kind);
  if (!isKind(fields) || KINDS[rendered.effectClass] !== fields.kind || rendered.targetRef !== targetOf(fields)) {
    throw invalid("rendered", "is for another operation or target");
  }
  if (Buffer.compare(bytesOf(fields), rendered.bytes) !== 0) throw invalid("rendered", "changed after rendering");
  return fields;
}
