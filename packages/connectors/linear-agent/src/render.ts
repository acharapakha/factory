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
import { Fault, invalid } from "./fault.ts";
import { canonical } from "./gate.ts";
import { isSafe, toPlain } from "./markdown.ts";

type Kind = RenderedWorkSourceFields["kind"];

const KINDS: Readonly<Record<WorkSourceEffectClass, Kind>> = {
  work_source_create_issue: "create_issue",
  work_source_update_issue: "update_issue",
  work_source_update_status: "update_status",
  work_source_comment: "comment",
  work_source_create_relation: "create_relation",
};
/** The fields of each kind. Any other field is refused, or it could carry a change that nobody approved. */
const FIELDS: Readonly<Record<Kind, readonly string[]>> = {
  create_issue: [
    ...["kind", "teamId", "title", "description", "stateId", "labelIds"],
    ...["milestoneId", "priority", "projectId", "markerKey"],
  ],
  update_issue: ["kind", "issueId", "title", "description", "labelIds", "milestoneId", "priority", "markerKey"],
  update_status: ["kind", "issueId", "stateId"],
  comment: ["kind", "issueId", "body", "markerKey"],
  create_relation: ["kind", "issueId", "relatedIssueId", "relationType"],
};

const unsafe = (reason: string) => new Fault({ kind: "unsafe_content", reason });
const bytesOf = (fields: RenderedWorkSourceFields) => new TextEncoder().encode(canonical(fields));
const targetOf = (fields: RenderedWorkSourceFields): string =>
  fields.kind === "create_issue" ? fields.teamId : fields.issueId;

function checkFields(fields: RenderedWorkSourceFields, effectClass: WorkSourceEffectClass, targetRef: string) {
  if (KINDS[effectClass] !== fields.kind) throw invalid("effectClass", "does not match the payload");
  if (targetRef !== targetOf(fields)) throw invalid("targetRef", "does not match the payload");
  if (!Object.keys(fields).every((key) => FIELDS[fields.kind].includes(key))) {
    throw invalid("payload", "has a field that this operation does not have");
  }
}

export function render(
  destination: WorkSourceRenderDestination,
  payload: WorkSourceRenderPayload,
  labels: WorkSourceContentLabels,
): RenderedWorkSourcePayload {
  if (typeof labels.untrusted !== "boolean" || typeof labels.sensitive !== "boolean") {
    throw invalid("labels", "untrusted and sensitive must be given");
  }
  const { effectClass, targetRef, allowedLinkHosts: hosts } = destination;
  checkFields(payload, effectClass, targetRef);
  const markerKey = "markerKey" in payload ? payload.markerKey : undefined;
  if (markerKey !== undefined && !MARKER_KEY.test(markerKey)) throw invalid("markerKey", "is not a safe token");

  const guarded = labels.untrusted && labels.sensitive;
  let format: WorkSourceRenderFormat = destination.format ?? "markdown";
  let downgradedToPlain = false;

  /** Checked on the final text: removing something can put the parts of a marker together. */
  const withoutMarker = (text: string): string => {
    if (/factory:key=/i.test(text.replaceAll("\\", ""))) throw unsafe("the text holds a factory marker of its own");
    return text;
  };
  const plain = (raw: string): string => {
    const text = toPlain(raw, hosts);
    if (!isSafe(text, hosts)) throw unsafe("the text is not clearly free of HTML, images and outside links");
    return text;
  };
  const title = (raw: string): string => {
    const oneLine = (guarded ? plain(raw) : raw).replace(/\s+/g, " ").trim();
    if (oneLine === "") throw unsafe("the title is empty");
    return withoutMarker(oneLine);
  };
  const body = (raw: string): string => {
    let text = raw.replace(/\r\n?/g, "\n");
    if (guarded && !isSafe(text, hosts)) {
      if (destination.allowPlainFallback !== true) throw unsafe("the text may hold HTML, an image or an outside link");
      text = plain(text);
      format = "plain";
      downgradedToPlain = true;
    }
    withoutMarker(text);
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
  return { effectClass, targetRef, renderedFields, bytes: bytesOf(renderedFields), format, downgradedToPlain };
}

/** Returns a copy of the fields, only if they are still the ones that were rendered, and of the expected kind. */
export function approved<K extends Kind>(
  rendered: RenderedWorkSourcePayload,
  ...kinds: readonly K[]
): Extract<RenderedWorkSourceFields, { readonly kind: K }> {
  // Copied before the check: the caller can still change its own object while the write is under way.
  const fields: RenderedWorkSourceFields = structuredClone(rendered.renderedFields);
  const isKind = (item: RenderedWorkSourceFields): item is Extract<RenderedWorkSourceFields, { readonly kind: K }> =>
    kinds.some((kind) => kind === item.kind);
  if (!isKind(fields)) throw invalid("rendered", "is for another operation");
  checkFields(fields, rendered.effectClass, rendered.targetRef);
  if (Buffer.compare(bytesOf(fields), rendered.bytes) !== 0) throw invalid("rendered", "changed after rendering");
  return fields;
}
