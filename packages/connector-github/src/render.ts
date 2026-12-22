import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import {
  type CodeHostDestination,
  type CodeHostResult,
  GIT_BRANCH_NAME,
  type ProposerLabels,
  type PrRenderPayload,
  type RenderedBody,
  type RenderRequest,
  SHA256_DIGEST,
  type Sha256Digest,
  type StrippedConstructKind,
} from "@acharapakha/factory-ports/code-host";
import { fail, invalid, ok, record } from "./http.ts";

const EFFECT_CLASS = /^[a-z][a-z0-9_]{0,63}$/;
const WIRE_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;
const TARGET_REF = /^[A-Za-z0-9][A-Za-z0-9._:/~-]{0,127}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const REACH_VALUES = new Set(["local", "project_inert", "project_active", "outside"]);
const TRIGGER_VALUES = new Set(["yes", "no", "unknown"]);
const DESTINATION_KEYS = new Set([
  "effectClass",
  "connectorInstanceId",
  "targetRef",
  "audience",
  "reach",
  "shipping",
  "triggersExecutor",
  "factsRevision",
  "checkedAt",
]);
const LABEL_KEYS = new Set(["untrusted", "sensitive"]);
const PAYLOAD_KEYS = new Set(["kind", "head", "base", "title", "body"]);

const SPOOFED_MARKER = /<!--\s*factory\s*:/i;

/** Computes the canonical SHA-256 digest over a PR's `{ head, base, title, body }` representation. */
export function prRepresentationDigest(pr: {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
}): Sha256Digest {
  const computed = contractsDigest({ head: pr.head, base: pr.base, title: pr.title, body: pr.body });
  if (!SHA256_DIGEST.test(computed)) throw new Error("Unexpected digest format");
  return `sha256:${computed.slice(7)}`;
}

function validateDestinationShape(value: unknown): value is CodeHostDestination {
  if (!record(value)) return false;
  for (const key of Object.keys(value)) {
    if (!DESTINATION_KEYS.has(key)) return false;
  }
  if (typeof value.effectClass !== "string" || !EFFECT_CLASS.test(value.effectClass)) return false;
  if (
    value.connectorInstanceId !== undefined &&
    (typeof value.connectorInstanceId !== "string" || !WIRE_ID.test(value.connectorInstanceId))
  ) {
    return false;
  }
  if (typeof value.targetRef !== "string" || !TARGET_REF.test(value.targetRef) || value.targetRef.includes("..")) {
    return false;
  }
  if (typeof value.audience !== "string" || !WIRE_ID.test(value.audience)) return false;
  if (typeof value.reach !== "string" || !REACH_VALUES.has(value.reach)) return false;
  if (typeof value.shipping !== "boolean") return false;
  if (typeof value.triggersExecutor !== "string" || !TRIGGER_VALUES.has(value.triggersExecutor)) return false;
  if (typeof value.factsRevision !== "string" || !WIRE_ID.test(value.factsRevision)) return false;
  if (
    typeof value.checkedAt !== "string" ||
    !ISO_INSTANT.test(value.checkedAt) ||
    !Number.isFinite(Date.parse(value.checkedAt))
  ) {
    return false;
  }
  return true;
}

function validateProposerLabels(value: unknown): value is ProposerLabels {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.every((k) => LABEL_KEYS.has(k))) return false;
  return typeof value.untrusted === "boolean" && typeof value.sensitive === "boolean";
}

function validatePayload(value: unknown): value is PrRenderPayload {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== PAYLOAD_KEYS.size || !keys.every((k) => PAYLOAD_KEYS.has(k))) return false;
  if (value.kind !== "pr") return false;
  if (typeof value.head !== "string" || !GIT_BRANCH_NAME.test(value.head)) return false;
  if (typeof value.base !== "string" || !GIT_BRANCH_NAME.test(value.base)) return false;
  if (typeof value.title !== "string" || /[\r\n\0]/.test(value.title) || value.title.trim().length === 0) return false;
  if (typeof value.body !== "string" || value.body.includes("\0")) return false;
  return true;
}

function normalizeBody(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n");
}

function normalizeTitle(text: string): string {
  return text.replace(/[ \t]+$/, "");
}

function sanitizeUntrustedSensitive(
  input: string,
  stripped: Set<StrippedConstructKind>,
): { readonly text: string; readonly safe: boolean } {
  let text = input;

  // 1. Collect reference definitions `[id]: url ...` so image and link references can be stripped cleanly.
  const refDefLine =
    /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*(<[^>\n]+>|[^\s]+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm;
  const refDefs = new Map<string, string>();
  for (const match of text.matchAll(refDefLine)) {
    const id = match[1]?.trim().toLowerCase();
    const url = match[2];
    if (id && url) refDefs.set(id, url);
  }

  // 2. Strip reference-style Markdown images `![alt][id]` and `![alt][]`.
  const imageRefIds = new Set<string>();
  text = text.replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (_m, alt: string, rawId: string) => {
    const id = (rawId || alt).trim().toLowerCase();
    if (id) imageRefIds.add(id);
    stripped.add("reference_image");
    return "";
  });

  // 3. Strip inline Markdown images `![alt](url "optional title")`.
  text = text.replace(/!\[[^\]]*\]\(\s*(?:<[^>\n]*>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\s*\)/g, () => {
    stripped.add("markdown_image");
    return "";
  });

  // 4. Strip raw HTML tags, comments, declarations and processing instructions.
  text = text.replace(
    /<!--[\s\S]*?-->|<![A-Za-z][^>]*>|<\?[\s\S]*?\?>|<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/g,
    () => {
      stripped.add("raw_html");
      return "";
    },
  );

  // 5. Strip Markdown inline external links `[text](url)` -> `text`.
  text = text.replace(
    /\[([^\]]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g,
    (full, label: string, angled: string | undefined, bare: string | undefined) => {
      const target = (angled ?? bare ?? "").trim();
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) {
        stripped.add("external_link");
        return label;
      }
      return full;
    },
  );

  // 6. Strip reference-style links `[text][id]` whose definition exists, and strip reference definitions.
  if (refDefs.size > 0) {
    text = text.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (full, label: string, rawId: string) => {
      const id = (rawId || label).trim().toLowerCase();
      if (refDefs.has(id)) {
        stripped.add("external_link");
        return label;
      }
      return full;
    });

    text = text.replace(refDefLine, (_m, rawId: string) => {
      const id = rawId.trim().toLowerCase();
      if (imageRefIds.has(id)) stripped.add("reference_image");
      else stripped.add("external_link");
      return "";
    });
  }

  // 7. Strip angle-bracket autolinks and bare URLs (including GFM www. autolinks).
  text = text.replace(/<(?:https?|ftp|mailto):[^>\s]+>/gi, () => {
    stripped.add("autolink");
    return "";
  });
  text = text.replace(/\b(?:https?|ftp):\/\/[^\s<>()]+/gi, () => {
    stripped.add("autolink");
    return "";
  });
  text = text.replace(/\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\/[^\s<>()]*)?/gi, () => {
    stripped.add("autolink");
    return "";
  });

  // 8. Fail closed on remaining unclosed/malformed HTML, entity obfuscation, or dangerous schemes.
  const suspicious =
    /<[A-Za-z!?/]/.test(text) ||
    /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|lt|gt|quot|apos|colon|sol|lpar|rpar);/i.test(text) ||
    /(?:javascript|vbscript|data):/i.test(text);

  if (!suspicious) return { text, safe: true };

  // Escape ambiguous markup/entities to plain text and mark safe: false so human review is forced.
  stripped.add("raw_html");
  const escaped = text
    .replace(/&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[A-Za-z][A-Za-z0-9]{1,15});/g, " ")
    .replaceAll("<", "[")
    .replaceAll(">", "]")
    .replace(/(?:javascript|vbscript|data):/gi, "");
  return { text: escaped, safe: false };
}

/** Validates, normalizes, optionally sanitizes, and digests a PR render request. */
export function renderPr(req: RenderRequest): CodeHostResult<RenderedBody> {
  if (!record(req)) return invalid("request");
  if (!validateDestinationShape(req.destination)) return invalid("destination");
  if (!validateProposerLabels(req.proposerLabels)) return invalid("proposerLabels");
  if (!validatePayload(req.payload)) return invalid("payload");

  const head = req.payload.head;
  const base = req.payload.base;
  let title = normalizeTitle(req.payload.title);
  let body = normalizeBody(req.payload.body);

  if (SPOOFED_MARKER.test(title) || SPOOFED_MARKER.test(body)) {
    return fail({
      kind: "policy_violation",
      rule: "spoofed_step_marker",
      reason: "Caller-supplied factory step marker is not allowed",
    });
  }

  let safe = true;
  const stripped = new Set<StrippedConstructKind>();

  if (req.proposerLabels.untrusted && req.proposerLabels.sensitive) {
    const cleanTitle = sanitizeUntrustedSensitive(title, stripped);
    const cleanBody = sanitizeUntrustedSensitive(body, stripped);
    title = normalizeTitle(cleanTitle.text);
    body = normalizeBody(cleanBody.text);
    safe = cleanTitle.safe && cleanBody.safe && title.trim().length > 0;
  }

  const digest = prRepresentationDigest({ head, base, title, body });
  return ok({
    kind: "pr",
    head,
    base,
    title,
    body,
    digest,
    safe,
    stripped: [...stripped],
  });
}
