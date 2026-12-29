import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { Ajv, type SchemaObject } from "ajv";
import { parseDocument } from "yaml";
import { KINDS, type Kind, type Unit } from "./workspace.ts";

/** A third-party package the unit uses, with its verdict. */
export interface External {
  readonly name: string;
  readonly verdict: "direct" | "contract";
  readonly reason: string;
  /** A dev-only tool, listed in devDependencies. */
  readonly dev?: boolean;
}

/** The one write a feature may make to tables it does not own. */
export interface CoWrite {
  readonly activity: string;
  readonly tables: readonly string[];
  readonly owner: string;
  readonly reason: string;
}

export interface Tables {
  readonly owns?: readonly string[];
  readonly reads?: readonly string[];
  readonly appends?: readonly string[];
  readonly co_writes?: CoWrite | "none";
}

/** A feature zone: the units it imports, plus the fields of its kind. */
export type Zone<T = object> = ({ readonly imports?: readonly string[] } & T) | "none";

/** A workflow zone's types and the Temporal contracts it calls and receives, by name. */
export interface WorkflowFields {
  readonly types?: readonly string[];
  readonly calls?: {
    readonly activities?: readonly string[];
    readonly children?: readonly string[];
    readonly signals?: readonly string[];
    readonly cancels?: readonly string[];
  };
  readonly receives?: { readonly signals?: readonly string[]; readonly updates?: readonly string[] };
}

/** An activity zone's activities, by contract name. */
export interface ActivityFields {
  readonly implements?: readonly string[];
}

/** An `api` zone's handlers and the signals and Updates they dispatch through the outbox. */
export interface ApiFields {
  readonly handlers?: readonly string[];
  readonly dispatches?: readonly string[];
}

/** The front matter fields the checks read. The schema file is the full definition. */
export interface CharterFrontMatter {
  readonly kind: Kind;
  readonly name: string;
  readonly purpose: string;
  readonly imports?: readonly string[];
  readonly domains?: readonly string[];
  readonly ports?: readonly string[];
  readonly external?: readonly External[];
  readonly entries?: readonly string[];
  /** Commands the unit ships; an app with `bin` is a client app. */
  readonly bin?: readonly string[];
  /** The port a connector implements: a port name, or `ports/<port>`. */
  readonly implements_port?: string;
  readonly tables?: Tables;
  readonly workflow?: Zone<WorkflowFields>;
  readonly activities?: Zone<ActivityFields>;
  readonly host_activities?: Zone<ActivityFields>;
  readonly api?: Zone<ApiFields>;
}

export interface Charter {
  readonly frontMatter: CharterFrontMatter;
  /** The Markdown after the front matter. */
  readonly body: string;
}

const schema: unknown = JSON.parse(readFileSync(new URL("./charter.schema.json", import.meta.url), "utf8"));
if (typeof schema !== "object" || schema === null) throw new Error("charter.schema.json is not an object");
// The schema's kind list and KINDS must agree, or C1 and the folder rules would drift apart.
const schemaKinds: unknown = Reflect.get(Reflect.get(Reflect.get(schema, "properties") ?? {}, "kind") ?? {}, "enum");
if (JSON.stringify(schemaKinds) !== JSON.stringify(KINDS))
  throw new Error("charter.schema.json kind enum differs from KINDS");
const validate = new Ajv({ allErrors: true }).compile<CharterFrontMatter>(schema as SchemaObject);

/** Splits `---` front matter from the body and validates it against the charter schema. */
export function parseCharter(text: string): Result<Charter, readonly string[]> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(text);
  if (match?.[1] === undefined) return err(["no YAML front matter between --- lines at the top"]);
  const frontMatter = parseFrontMatter(match[1]);
  return frontMatter.ok ? ok({ frontMatter: frontMatter.value, body: match[2] ?? "" }) : frontMatter;
}

// Fixture trees and checks share charter contents. Key by text so edits are visible
// even when a caller checks the same path again.
const frontMatterCache = new Map<string, Result<CharterFrontMatter, readonly string[]>>();

function parseFrontMatter(text: string): Result<CharterFrontMatter, readonly string[]> {
  const cached = frontMatterCache.get(text);
  if (cached !== undefined) return cached;
  const parsed = readFrontMatter(text);
  // Bound memory when the checker is used by a long-lived caller.
  if (frontMatterCache.size >= 512) frontMatterCache.clear();
  frontMatterCache.set(text, parsed);
  return parsed;
}

function readFrontMatter(text: string): Result<CharterFrontMatter, readonly string[]> {
  const doc = parseDocument(text);
  if (doc.errors.length > 0)
    return err(doc.errors.map((e) => `front matter is not valid YAML: ${e.message.split("\n")[0]}`));
  const data: unknown = doc.toJS();
  if (!validate(data)) {
    return err(
      (validate.errors ?? []).map((e) => {
        const at = e.instancePath === "" ? "front matter" : `front matter ${e.instancePath.slice(1)}`;
        const allowed = "allowedValues" in e.params ? `: ${JSON.stringify(e.params.allowedValues)}` : "";
        const extra = "additionalProperty" in e.params ? ` "${String(e.params.additionalProperty)}"` : "";
        return `${at} ${e.message ?? "is invalid"}${extra}${allowed}`;
      }),
    );
  }
  return ok(data);
}

/** The sections every charter needs; a domain also defines its language. */
export function requiredSections(kind: Kind): readonly string[] {
  return kind === "domain" ? ["Boundary", "Interface", "State", "Language"] : ["Boundary", "Interface", "State"];
}

/**
 * Names each required part of the body that is missing or empty: the `#` title with its
 * what-and-why text, then each `##` section. "none" counts as content; whitespace does not.
 * Headings inside fenced code blocks are ignored.
 */
export function emptySections(body: string, kind: Kind): readonly string[] {
  const parts = new Map<string, string[]>();
  let current: string[] | undefined;
  let fenced = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      current = [];
      const key = heading[1] === "#" ? "#" : heading[2];
      if (!parts.has(key)) parts.set(key, current);
      continue;
    }
    current?.push(line);
  }
  const hasText = (key: string): boolean => (parts.get(key) ?? []).some((line) => line.trim() !== "");
  const problems: string[] = [];
  if (!parts.has("#")) problems.push('no "# <unit>" title');
  else if (!hasText("#")) problems.push("no what-and-why text under the title");
  for (const section of requiredSections(kind)) {
    if (!parts.has(section)) problems.push(`no "## ${section}" section`);
    else if (!hasText(section)) problems.push(`"## ${section}" is empty`);
  }
  return problems;
}

/** The front matter of every unit whose charter is present and valid, by unit dir. C1 reports the rest. */
export function validCharters(root: string, units: readonly Unit[]): ReadonlyMap<string, CharterFrontMatter> {
  const charters = new Map<string, CharterFrontMatter>();
  for (const unit of units) {
    const path = join(root, unit.dir, "CHARTER.md");
    if (!existsSync(path)) continue;
    const charter = parseCharter(readFileSync(path, "utf8"));
    if (charter.ok) charters.set(unit.dir, charter.value.frontMatter);
  }
  return charters;
}

/** The marker a charter puts after a contract name that contracts does not declare yet. */
const PROVISIONAL = " (p)";

/** A charter's contract name without its provisional marker. */
export const contractId = (name: string): string =>
  name.endsWith(PROVISIONAL) ? name.slice(0, -PROVISIONAL.length) : name;

/** Whether a charter marks a contract name as provisional. */
export const isProvisional = (name: string): boolean => name.endsWith(PROVISIONAL);

/** Every workspace unit a charter names: `imports`, `domains`, `ports` and each zone's `imports`. */
export function declaredUnits(charter: CharterFrontMatter): string[] {
  const zones = [charter.workflow, charter.activities, charter.host_activities, charter.api];
  const refs = [
    ...(charter.imports ?? []),
    ...(charter.domains ?? []),
    ...(charter.ports ?? []),
    ...zones.flatMap((zone) => (zone === undefined || zone === "none" ? [] : (zone.imports ?? []))),
  ];
  // `ports/worker-runtime` is an entry of the `ports` unit.
  return [...new Set(refs.map((ref) => ref.split("/")[0] ?? ref))];
}
