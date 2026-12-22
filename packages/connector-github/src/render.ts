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
const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;

/** Normalizes PR title and body line endings and trailing line whitespace identically for render and read-back. */
export function normalizePrText(pr: { readonly title: string; readonly body: string }): {
  readonly title: string;
  readonly body: string;
} {
  return {
    title: pr.title.replace(/[ \t]+$/, ""),
    body: pr.body
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/, ""))
      .join("\n"),
  };
}

/** Computes the canonical SHA-256 digest over a normalized PR `{ head, base, title, body }` representation. */
export function prRepresentationDigest(pr: {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
}): Sha256Digest {
  const normalized = normalizePrText(pr);
  const computed = contractsDigest({
    head: pr.head,
    base: pr.base,
    title: normalized.title,
    body: normalized.body,
  });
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
  if (typeof value.targetRef !== "string" || !WIRE_ID.test(value.targetRef)) return false;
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

/**
 * Escapes every character with meaning in GitHub-flavoured Markdown or HTML so untrusted-and-sensitive
 * text renders strictly as visible plain text, and breaks mentions, issue references and bare URLs.
 */
function escapePlainTextForGitHub(input: string, stripped: Set<StrippedConstructKind>): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i] ?? "";
    const next = input[i + 1] ?? "";
    if (ch === "&") {
      out += "&amp;";
      stripped.add("raw_html");
    } else if (ch === "<") {
      out += "&lt;";
      stripped.add("raw_html");
    } else if (ch === ">") {
      out += "&gt;";
      stripped.add("raw_html");
    } else if (ch === "@") {
      out += next !== "" && !/\s/.test(next) ? "\\@ " : "\\@";
      stripped.add("autolink");
    } else if (ch === "#") {
      out += next !== "" && !/\s/.test(next) ? "\\# " : "\\#";
      stripped.add("autolink");
    } else if (ch === ":" && input.startsWith("//", i + 1)) {
      out += "\\: ";
      stripped.add("autolink");
    } else if (
      ch === "." &&
      i >= 3 &&
      input.slice(i - 3, i).toLowerCase() === "www" &&
      next !== "" &&
      !/\s/.test(next)
    ) {
      out += "\\. ";
      stripped.add("autolink");
    } else if (ch === "-" && i >= 2 && input.slice(i - 2, i).toLowerCase() === "gh" && next >= "0" && next <= "9") {
      out += "\\- ";
      stripped.add("autolink");
    } else if (ASCII_PUNCTUATION.test(ch)) {
      out += `\\${ch}`;
      if (ch === "!") stripped.add("markdown_image");
      else if (ch === "[" || ch === "]") stripped.add("external_link");
    } else {
      out += ch;
    }
  }
  return out;
}

/** Validates, normalizes, escapes untrusted-and-sensitive content to plain text, and digests a PR render request. */
export function renderPr(req: RenderRequest): CodeHostResult<RenderedBody> {
  if (!record(req)) return invalid("request");
  if (!validateDestinationShape(req.destination)) return invalid("destination");
  if (!validateProposerLabels(req.proposerLabels)) return invalid("proposerLabels");
  if (!validatePayload(req.payload)) return invalid("payload");

  const head = req.payload.head;
  const base = req.payload.base;
  let { title, body } = normalizePrText(req.payload);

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
    const escaped = normalizePrText({
      title: escapePlainTextForGitHub(title, stripped),
      body: escapePlainTextForGitHub(body, stripped),
    });
    title = escaped.title;
    body = escaped.body;
    safe = title.trim().length > 0;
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
