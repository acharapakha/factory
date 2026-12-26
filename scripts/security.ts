// security: verifies the checked list of factory security promises against their tests,
// and scans a Git diff (added lines and commit messages) for secret patterns using the
// pinned gitleaks scanner.
//
//   node scripts/security.ts check-promises
//   node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_LIMITS, openScanner, type Scanner } from "../packages/platform/scan/src/index.ts";

export type CiJob = "package" | "lint" | "isolation" | "images" | "container-runtime" | "local-stack" | "security";

export interface PromiseTest {
  readonly file: string;
  readonly test: string;
  readonly job: CiJob;
}

export interface OpenGap {
  readonly reason: string;
}

export interface SecurityPromise {
  readonly id: string;
  readonly promise: string;
  readonly tests: readonly PromiseTest[];
  readonly openGap?: OpenGap;
}

/**
 * Checked list of what the factory promises about security, mapped to the tests that prove
 * each promise in CI. A test that is renamed, removed or skipped fails `check-promises`.
 */
export const SECURITY_PROMISES: readonly SecurityPromise[] = [
  {
    id: "agent-cannot-read-host",
    promise: "The agent cannot read the host",
    tests: [
      {
        file: "packages/connectors/runtime-claude/tests/check.test.ts",
        test: "a closed program passes, with evidence the contract accepts, and may then start",
        job: "package",
      },
      {
        file: "packages/connectors/runtime-claude/tests/check.test.ts",
        test: "a tool that only tells whether a file exists is an open route",
        job: "package",
      },
      {
        file: "packages/connectors/runtime-claude/tests/check.test.ts",
        test: "a tool that isn't expected fails",
        job: "package",
      },
      {
        file: "packages/connectors/runtime-claude/tests/check.test.ts",
        test: "a later check that fails takes the pass away",
        job: "package",
      },
      {
        file: "packages/connectors/runtime-claude/tests/check.test.ts",
        test: "no start of the check gets a variable from outside the allowlist",
        job: "package",
      },
      {
        file: "packages/connectors/runtime-claude/tests/session.test.ts",
        test: "has exactly the closed arguments and the allowed variables, and the token in one private file",
        job: "package",
      },
      {
        file: "apps/runner/tests/start.test.ts",
        test: "the runner checks the program before it connects",
        job: "package",
      },
      {
        file: "packages/connectors/container-docker/tests/profile.test.ts",
        test: "strict payload pins every field, ignores image labels and keeps the environment explicit",
        job: "package",
      },
      {
        file: "images/test/sandbox.test.ts",
        test: "the profile holds from inside the container",
        job: "images",
      },
      {
        file: "packages/connectors/container-docker/tests/docker.sandbox.ts",
        test: "a sandbox is isolated and holds nothing it was not given",
        job: "container-runtime",
      },
    ],
  },
  {
    id: "no-provider-login",
    promise: "No provider login in a container, in factory storage, or in workflow history",
    tests: [
      {
        file: "packages/ports/tests/container-runtime.test.ts",
        test: "enforces policy_violation and invalid_spec guards across create, image trust, env allowlist, exec and exit",
        job: "package",
      },
      {
        file: "images/test/sandbox.test.ts",
        test: "the profile holds from inside the container",
        job: "images",
      },
      {
        file: "images/test/sandbox.test.ts",
        test: "the image has no CLI of a provider and no configuration for one",
        job: "images",
      },
      {
        file: "packages/connectors/container-docker/tests/docker.sandbox.ts",
        test: "a sandbox is isolated and holds nothing it was not given",
        job: "container-runtime",
      },
      {
        file: "packages/features/session/tests/output.test.ts",
        test: "a split encoded login is confined to private quarantine",
        job: "package",
      },
      {
        file: "packages/features/session/tests/output.test.ts",
        test: "a journal checks the active interval at completion, including replaced credentials",
        job: "package",
      },
      {
        file: "packages/features/session/tests/host.test.ts",
        test: "fresh turn directories, native resume, sealed replay and cleanup",
        job: "package",
      },
      {
        file: "packages/domain/ledger/tests/cite-and-quotes.test.ts",
        test: "cite refuses NUL bytes and suspected secrets without echoing values",
        job: "package",
      },
      {
        file: "apps/api/tests/projects.postgres.ts",
        test: "a repository that names the address of the Claude account is refused before the project opens",
        job: "isolation",
      },
      {
        file: "deploy/local/test/factory.test.ts",
        test: "the runner gets no secret, every address is loopback and no port is used twice",
        job: "local-stack",
      },
      {
        file: "packages/features/session/tests/host-history.test.ts",
        test: "replayed workflow history carries the binding hash and no bearer, login, path or text",
        job: "package",
      },
    ],
  },
  {
    id: "network-only-through-proxy",
    promise: "Sandbox network traffic goes only through the proxy and only to allowed hosts",
    tests: [
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "everything but a listed host on port 443 is refused before a lookup",
        job: "package",
      },
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "a connection without this run's token or from another run's network is refused",
        job: "package",
      },
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "a host with any private address is refused",
        job: "package",
      },
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "a greeting that doesn't name exactly the requested host never leaves",
        job: "package",
      },
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "taking a host off the list closes its open connections, and the log says so afterwards",
        job: "package",
      },
      {
        file: "apps/proxy/tests/tunnels.test.ts",
        test: "settings that can't be read allow nothing",
        job: "package",
      },
      {
        file: "images/test/proxy.test.ts",
        test: "no other host, no direct connection and no outside name",
        job: "images",
      },
      {
        file: "images/test/proxy.test.ts",
        test: "another run gets nothing with its own token, with a stolen one or from the other network",
        job: "images",
      },
      {
        file: "images/test/proxy.test.ts",
        test: "taking the registry off the list closes an open connection",
        job: "images",
      },
      {
        file: "packages/connectors/container-docker/tests/docker.sandbox.ts",
        test: "a sandbox's resolver forwards no query",
        job: "container-runtime",
      },
    ],
  },
  {
    id: "invalid-run-token-refused",
    promise: "A run token that is old, replaced, or unknown is refused",
    tests: [
      {
        file: "packages/features/gateway/tests/http.test.ts",
        test: "bootstrap refuses missing, unknown, superseded and unavailable credentials separately",
        job: "package",
      },
      {
        file: "packages/features/gateway/tests/http.test.ts",
        test: "loss of admission blocks dispatch without exposing the cause",
        job: "package",
      },
      {
        file: "packages/features/gateway/tests/store.postgres.ts",
        test: "a revoked, replaced or expired token is refused at the next call",
        job: "isolation",
      },
      {
        file: "packages/platform-db/tests/postgres.ts",
        test: "both token callers lose the binding on a fence bump or expiry",
        job: "isolation",
      },
      {
        file: "packages/features/session/tests/host.test.ts",
        test: "binding, generation and presentation are checked before start",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/authorization.test.ts",
        test: "request: only a valid identity is identified; each invalid one is rejected with its reason",
        job: "package",
      },
    ],
  },
  {
    id: "approval-covers-one-commit",
    promise: "An approval covers exactly one commit",
    tests: [
      {
        file: "packages/contracts/tests/approval-scope.test.ts",
        test: "approvalScopeDigest rejects short action: merge missing bindings and mismatched or missing ship heads",
        job: "package",
      },
      {
        file: "packages/contracts/tests/approval-scope.test.ts",
        test: "verifyApprovalScopeDigest accepts a matching stored scope and refuses stale or tampered ones",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/approval.test.ts",
        test: "approve: the digest, eligibility and T3 step-up each hold or refuse",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/authorization.test.ts",
        test: "approved: only a free entry of this approval for exactly this step allows it",
        job: "package",
      },
      {
        file: "packages/features/ship/tests/ship.test.ts",
        test: "one digest-bound owner review covers the push, PR and conditional merge before CI",
        job: "package",
      },
      {
        file: "packages/features/ship/tests/ship.test.ts",
        test: "plans pin the original request, key the operation by head and base, and update an existing PR",
        job: "package",
      },
      {
        file: "packages/features/ship/tests/ship.test.ts",
        test: "requires completed evidence bound to the exact approved operation and merge",
        job: "package",
      },
      {
        file: "packages/features/broker/tests/broker.test.ts",
        test: "wrong-head CI refuses merge and a moved branch or edited PR voids approval",
        job: "package",
      },
      {
        file: "packages/features/pipeline/tests/ship-stage.test.ts",
        test: "after red CI a new commit needs a new approval",
        job: "package",
      },
      {
        file: "packages/features/pipeline/tests/ship-stage.test.ts",
        test: "a base that moved before anything was sent needs a new operation and approval",
        job: "package",
      },
      {
        file: "apps/api/tests/approvals.postgres.ts",
        test: "a fresh code approves once and everything else is refused",
        job: "isolation",
      },
    ],
  },
  {
    id: "agent-cannot-approve",
    promise: "An agent cannot approve",
    tests: [
      {
        file: "apps/api/tests/approvals.postgres.ts",
        test: "with the code switched off only the owner's own login approves, once and exactly what was shown",
        job: "isolation",
      },
      {
        file: "apps/api/tests/approvals.postgres.ts",
        test: "what a reviewer said changes nothing about who may approve",
        job: "isolation",
      },
      {
        file: "apps/api/tests/approvals.postgres.ts",
        test: "a program with its own login approves what is not critical, and nothing else",
        job: "isolation",
      },
      {
        file: "packages/domain/policy/tests/approval.test.ts",
        test: "approve: malformed approver flags and unknown tiers fail closed",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/approval.test.ts",
        test: "without the owner only a gate with nothing critical is approved, and only for its own digest",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/critical.test.ts",
        test: "a change to the rules themselves needs the owner, and says that it can be taken back",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/critical.test.ts",
        test: "a change to the job that a merge waits for needs the owner",
        job: "package",
      },
      {
        file: "packages/features/human-desk/tests/desk.test.ts",
        test: "model output cannot invent references, factual text, verification or executable authority",
        job: "package",
      },
      {
        file: "packages/features/gateway/tests/policy.test.ts",
        test: "every assembled tool must resolve uniquely at its pinned version and audience",
        job: "package",
      },
      {
        file: "scripts/approver.test.ts",
        test: "a program's approval counts only with the mode on, and one that names nobody never does",
        job: "lint",
      },
    ],
  },
  {
    id: "untrusted-text-quoted",
    promise: "Untrusted text is quoted and never followed",
    tests: [
      {
        file: "packages/features/intake/tests/ticket.test.ts",
        test: "read one ticket and preserve its sources",
        job: "package",
      },
      {
        file: "packages/features/session/tests/workspace-tools.test.ts",
        test: "output is framed as untrusted, and can't end its own frame",
        job: "package",
      },
      {
        file: "packages/features/messaging/tests/objective.postgres.ts",
        test: "a turn gets the stored ticket text, still untrusted, and a retry gets the same content",
        job: "isolation",
      },
      {
        file: "packages/features/messaging/tests/objective.postgres.ts",
        test: "a ticket stored without a mark still makes the run untrusted",
        job: "isolation",
      },
      {
        file: "packages/domain/ledger/tests/cite-and-quotes.test.ts",
        test: "authorityOf classifies owner, trusted machine, and agent producers",
        job: "package",
      },
      {
        file: "packages/domain/ledger/tests/cite-and-quotes.test.ts",
        test: "cite accepts untrusted quoted_third_party and refuses clean labels on it",
        job: "package",
      },
      {
        file: "packages/domain/policy/tests/presentation.test.ts",
        test: "presentationCheck is exhaustive over labels × egress × released-match × access, and never breaks I1",
        job: "package",
      },
      {
        file: "packages/features/broker/tests/request-text.test.ts",
        test: "no message can leave its code block",
        job: "package",
      },
      {
        file: "packages/features/broker/tests/request-text.test.ts",
        test: "a message can't hold a hidden comment, an invisible character or half a sign",
        job: "package",
      },
      {
        file: "packages/connectors/github/tests/render.test.ts",
        test: "renders untrusted and sensitive attacks as plain text verified by a real GFM parser",
        job: "package",
      },
      {
        file: "packages/connectors/linear-agent/tests/guarantees.test.ts",
        test: "a repeated or changed write never reaches Linear",
        job: "package",
      },
      {
        file: "packages/connectors/linear-agent/tests/guarantees.test.ts",
        test: "guarded text with anything but plain Markdown and allowed links is refused",
        job: "package",
      },
    ],
  },
  {
    id: "project-isolation",
    promise: "One project cannot read another project's data",
    tests: [
      {
        file: "packages/platform-db/tests/postgres.ts",
        test: "raw service SQL enforces visibility, write checks and complete references",
        job: "isolation",
      },
      {
        file: "packages/platform-db/tests/postgres.ts",
        test: "directory access follows live grants, connector bindings and lifecycle",
        job: "isolation",
      },
      {
        file: "packages/platform-db/tests/postgres.ts",
        test: "a privilege or role change that allows a project switch stops the next transaction",
        job: "isolation",
      },
      {
        file: "packages/platform-db/tests/postgres.ts",
        test: "10,000 interleaved transactions leave no scope or foreign row behind",
        job: "isolation",
      },
      {
        file: "packages/platform/bus/tests/nats.ts",
        test: "each project receives only its own wake on a shared subject",
        job: "isolation",
      },
      {
        file: "packages/platform/bus/tests/nats.ts",
        test: "project identities cannot reach system, JetStream, reply, wildcard or undeclared subjects",
        job: "isolation",
      },
      {
        file: "packages/platform/temporal/tests/temporal.test.ts",
        test: "refuses shared and unknown namespace modes",
        job: "package",
      },
      {
        file: "packages/platform/temporal/tests/temporal.test.ts",
        test: "refuses a stored route with a foreign namespace, queue or workflow ID",
        job: "package",
      },
      {
        file: "packages/platform/temporal/tests/temporal.test.ts",
        test: "refuses a valid payload for another project, item, step or receiver",
        job: "package",
      },
      {
        file: "packages/features/gateway/tests/store.postgres.ts",
        test: "a run cannot read, cite or follow what belongs to another item or project",
        job: "isolation",
      },
      {
        file: "packages/connectors/artifacts-fs/tests/store.test.ts",
        test: "refuses symlinks on parent folders and target files on read and create, leaving P2 unchanged",
        job: "package",
      },
      {
        file: "packages/connectors/artifacts-fs/tests/store.test.ts",
        test: "refuses hard links on read, has, and create, leaving P2 unchanged",
        job: "package",
      },
      {
        file: "packages/features/intake/tests/ticket.test.ts",
        test: "reject a ticket from another project",
        job: "package",
      },
      {
        file: "apps/api/tests/tickets.test.ts",
        test: "each project has its own answer, and one without a tracker says so",
        job: "package",
      },
      {
        file: "packages/features/session/tests/output.test.ts",
        test: "only the exact project subtree is read, and a binary artifact survives unchanged",
        job: "package",
      },
      {
        file: "packages/connectors/container-docker/tests/docker.sandbox.ts",
        test: "a run's files stay with it while two runs share a project",
        job: "container-runtime",
      },
    ],
  },
  {
    id: "secret-pattern-stops-change",
    promise: "A secret pattern in a change stops it",
    tests: [
      {
        file: "packages/platform/scan/tests/scan.test.ts",
        test: "a gitleaks:allow comment in the input does not hide a token",
        job: "package",
      },
      {
        file: "packages/platform/scan/tests/scan.test.ts",
        test: "a placeholder-looking value outside the placeholder format is found",
        job: "package",
      },
      {
        file: "packages/platform/scan/tests/scan.test.ts",
        test: "same input, same findings, in the same order",
        job: "package",
      },
      {
        file: "packages/platform/scan/tests/scan.test.ts",
        test: "a secret one layer past maxDecodeDepth fails the scan instead of passing clean",
        job: "package",
      },
      {
        file: "packages/features/session/tests/push.test.ts",
        test: "scanner hits quarantine the full history and request containment even on storage failure",
        job: "package",
      },
      {
        file: "packages/features/session/tests/push.test.ts",
        test: "the active login check covers commit metadata",
        job: "package",
      },
      {
        file: "packages/features/session/tests/push.test.ts",
        test: "contained bytes from history stay in private quarantine",
        job: "package",
      },
      {
        file: "packages/features/session/tests/push.test.ts",
        test: "scan failures expose only fixed denials",
        job: "package",
      },
      {
        file: "scripts/security.test.ts",
        test: "diff scan stops when a change adds a secret pattern without showing the value",
        job: "lint",
      },
    ],
  },
];

// --- Minimal JS/TS tokenizer and node:test call inspector ---

type TokenKind = "ident" | "string" | "punct" | "other";

interface Token {
  readonly kind: TokenKind;
  readonly value: string;
}

const REGEX_LEAD_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "of",
  "in",
  "typeof",
  "void",
  "delete",
  "await",
  "yield",
  "else",
  "do",
  "new",
]);

const REGEX_LEAD_PUNCT = new Set([
  "(",
  "[",
  "{",
  ",",
  ";",
  ":",
  "=",
  "!",
  "&",
  "|",
  "?",
  "+",
  "-",
  "*",
  "%",
  "^",
  "~",
  "<",
  ">",
  "=>",
]);

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$";
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function decodeEscape(source: string, index: number): { readonly char: string; readonly next: number } {
  const ch = source[index];
  if (ch === undefined) return { char: "", next: index };
  switch (ch) {
    case "n":
      return { char: "\n", next: index + 1 };
    case "r":
      return { char: "\r", next: index + 1 };
    case "t":
      return { char: "\t", next: index + 1 };
    case "0":
      return { char: "\0", next: index + 1 };
    case "x": {
      const hex = source.slice(index + 1, index + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) return { char: String.fromCharCode(Number.parseInt(hex, 16)), next: index + 3 };
      return { char: ch, next: index + 1 };
    }
    case "u": {
      if (source[index + 1] === "{") {
        const end = source.indexOf("}", index + 2);
        if (end > index + 2) {
          const code = Number.parseInt(source.slice(index + 2, end), 16);
          if (Number.isFinite(code)) return { char: String.fromCodePoint(code), next: end + 1 };
        }
      } else {
        const hex = source.slice(index + 1, index + 5);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          return { char: String.fromCharCode(Number.parseInt(hex, 16)), next: index + 5 };
        }
      }
      return { char: ch, next: index + 1 };
    }
    case "\n":
      return { char: "", next: index + 1 };
    case "\r":
      return { char: "", next: source[index + 1] === "\n" ? index + 2 : index + 1 };
    default:
      return { char: ch, next: index + 1 };
  }
}

/** Tokenizes TypeScript/JavaScript source while skipping comments and regex literals accurately. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const templateBraceStack: number[] = [];
  let braceDepth = 0;
  let i = 0;

  const canStartRegex = (): boolean => {
    const prev = tokens.at(-1);
    if (prev === undefined) return true;
    if (prev.kind === "punct") return REGEX_LEAD_PUNCT.has(prev.value);
    if (prev.kind === "ident") return REGEX_LEAD_KEYWORDS.has(prev.value);
    return false;
  };

  const readTemplateTail = (start: number, isHead: boolean): number => {
    let pos = start;
    let text = "";
    while (pos < source.length) {
      const ch = source[pos] ?? "";
      if (ch === "`") {
        if (isHead) tokens.push({ kind: "string", value: text });
        else tokens.push({ kind: "other", value: "`" });
        return pos + 1;
      }
      if (ch === "\\" && pos + 1 < source.length) {
        const esc = decodeEscape(source, pos + 1);
        text += esc.char;
        pos = esc.next;
        continue;
      }
      if (ch === "$" && source[pos + 1] === "{") {
        tokens.push({ kind: "other", value: "${" });
        templateBraceStack.push(braceDepth);
        braceDepth += 1;
        return pos + 2;
      }
      text += ch;
      pos += 1;
    }
    return pos;
  };

  while (i < source.length) {
    const ch = source[i] ?? "";
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f") {
      i += 1;
      continue;
    }
    // Line comment
    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    // Block comment
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    // Regex literal
    if (ch === "/" && canStartRegex()) {
      let pos = i + 1;
      let inClass = false;
      while (pos < source.length) {
        const c = source[pos] ?? "";
        if (c === "\\") {
          pos += 2;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          pos += 1;
          while (pos < source.length && isIdentStart(source[pos] ?? "")) pos += 1;
          break;
        }
        pos += 1;
      }
      tokens.push({ kind: "other", value: "/re/" });
      i = pos;
      continue;
    }
    // Quoted string
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let pos = i + 1;
      let text = "";
      while (pos < source.length) {
        const c = source[pos] ?? "";
        if (c === quote) {
          pos += 1;
          break;
        }
        if (c === "\\" && pos + 1 < source.length) {
          const esc = decodeEscape(source, pos + 1);
          text += esc.char;
          pos = esc.next;
          continue;
        }
        text += c;
        pos += 1;
      }
      tokens.push({ kind: "string", value: text });
      i = pos;
      continue;
    }
    // Template literal
    if (ch === "`") {
      i = readTemplateTail(i + 1, true);
      continue;
    }
    // Closing brace of template interpolation
    if (ch === "}" && templateBraceStack.length > 0 && braceDepth - 1 === templateBraceStack.at(-1)) {
      templateBraceStack.pop();
      braceDepth -= 1;
      i = readTemplateTail(i + 1, false);
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      tokens.push({ kind: "punct", value: "{" });
      i += 1;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      tokens.push({ kind: "punct", value: "}" });
      i += 1;
      continue;
    }
    if (ch === "=" && source[i + 1] === ">") {
      tokens.push({ kind: "punct", value: "=>" });
      i += 2;
      continue;
    }
    if (isIdentStart(ch)) {
      let pos = i + 1;
      while (pos < source.length && isIdentPart(source[pos] ?? "")) pos += 1;
      tokens.push({ kind: "ident", value: source.slice(i, pos) });
      i = pos;
      continue;
    }
    if ("()[],.;:+-*%^~<>=!&|?".includes(ch)) {
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }
    i += 1;
  }
  return tokens;
}

export type TestStatus = "active" | "skipped" | "todo" | "only";

export interface DiscoveredTest {
  readonly name: string;
  readonly status: TestStatus;
  readonly detail?: string;
}

export interface FileInspection {
  readonly tests: readonly DiscoveredTest[];
  readonly hasOnly: boolean;
}

/** Finds matching closing delimiter index for `(`, `{`, or `[`. */
function findMatching(tokens: readonly Token[], openIndex: number, open: string, close: string): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok?.kind === "punct" && tok.value === open) depth += 1;
    else if (tok?.kind === "punct" && tok.value === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Splits top-level comma-separated argument slices inside `( ... )`. */
function splitArgs(tokens: readonly Token[], openParen: number, closeParen: number): Token[][] {
  const args: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (let i = openParen + 1; i < closeParen; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;
    if (tok.kind === "punct" && (tok.value === "(" || tok.value === "{" || tok.value === "[")) depth += 1;
    else if (tok.kind === "punct" && (tok.value === ")" || tok.value === "}" || tok.value === "]")) depth -= 1;
    if (tok.kind === "punct" && tok.value === "," && depth === 0) {
      args.push(current);
      current = [];
    } else {
      current.push(tok);
    }
  }
  if (current.length > 0) args.push(current);
  return args;
}

/** Inspects a node:test options object `{ skip, todo, only }`. */
function inspectOptionsObject(arg: readonly Token[]): { readonly status: TestStatus; readonly detail?: string } {
  if (arg[0]?.kind !== "punct" || arg[0].value !== "{") return { status: "active" };
  let depth = 0;
  for (let i = 1; i < arg.length - 1; i += 1) {
    const tok = arg[i];
    if (!tok) continue;
    if (tok.kind === "punct" && (tok.value === "{" || tok.value === "(" || tok.value === "[")) {
      depth += 1;
      continue;
    }
    if (tok.kind === "punct" && (tok.value === "}" || tok.value === ")" || tok.value === "]")) {
      depth -= 1;
      continue;
    }
    if (depth !== 0) continue;
    if (
      (tok.kind === "ident" || tok.kind === "string") &&
      (tok.value === "skip" || tok.value === "todo" || tok.value === "only")
    ) {
      const next = arg[i + 1];
      // Shorthand `{ skip }` means truthy variable -> treat as active skip/todo/only.
      if (next?.kind !== "punct" || next.value !== ":") {
        if (tok.value === "skip") return { status: "skipped", detail: "options.skip" };
        if (tok.value === "todo") return { status: "todo", detail: "options.todo" };
        if (tok.value === "only") return { status: "only", detail: "options.only" };
        continue;
      }
      const val = arg[i + 2];
      const endOfProp = arg[i + 3];
      const isSingleLiteralFalseOrUndefined =
        val?.kind === "ident" &&
        (val.value === "false" || val.value === "undefined") &&
        (endOfProp === undefined ||
          (endOfProp.kind === "punct" && (endOfProp.value === "," || endOfProp.value === "}")));
      if (!isSingleLiteralFalseOrUndefined) {
        if (tok.value === "skip") return { status: "skipped", detail: "options.skip" };
        if (tok.value === "todo") return { status: "todo", detail: "options.todo" };
        if (tok.value === "only") return { status: "only", detail: "options.only" };
      }
    }
  }
  return { status: "active" };
}

/** Extracts the first parameter identifier of a test callback (`(t) => ...`, `async (t) => ...`, `function(t) {}`). */
function callbackParamName(arg: readonly Token[]): { readonly param?: string; readonly bodyStart: number } {
  let idx = 0;
  if (arg[idx]?.kind === "ident" && arg[idx]?.value === "async") idx += 1;
  if (arg[idx]?.kind === "ident" && arg[idx]?.value === "function") {
    idx += 1;
    if (arg[idx]?.kind === "ident") idx += 1;
  }
  if (arg[idx]?.kind === "punct" && arg[idx]?.value === "(") {
    const close = findMatching(arg, idx, "(", ")");
    const first = arg[idx + 1];
    const param = first?.kind === "ident" ? first.value : undefined;
    let bodyStart = close + 1;
    // Skip return type annotation if present before `=>` or `{`.
    while (bodyStart < arg.length) {
      const t = arg[bodyStart];
      if (t?.kind === "punct" && (t.value === "=>" || t.value === "{")) {
        if (t.value === "=>") bodyStart += 1;
        break;
      }
      bodyStart += 1;
    }
    return param === undefined ? { bodyStart } : { param, bodyStart };
  }
  if (arg[idx]?.kind === "ident" && arg[idx + 1]?.kind === "punct" && arg[idx + 1]?.value === "=>") {
    return { param: arg[idx]?.value ?? "", bodyStart: idx + 2 };
  }
  return { bodyStart: 0 };
}

/** Checks whether the test callback itself calls `<param>.skip(...)` or `<param>.todo(...)`. */
function bodySkipOrTodo(arg: readonly Token[]): { readonly status: TestStatus; readonly detail?: string } {
  const { param, bodyStart } = callbackParamName(arg);
  if (!param) return { status: "active" };
  for (let i = bodyStart; i + 3 < arg.length; i += 1) {
    const a = arg[i];
    const dot = arg[i + 1];
    const method = arg[i + 2];
    const open = arg[i + 3];
    if (
      a?.kind === "ident" &&
      a.value === param &&
      dot?.kind === "punct" &&
      dot.value === "." &&
      method?.kind === "ident" &&
      (method.value === "skip" || method.value === "todo") &&
      open?.kind === "punct" &&
      open.value === "("
    ) {
      return method.value === "skip"
        ? { status: "skipped", detail: `${param}.skip()` }
        : { status: "todo", detail: `${param}.todo()` };
    }
  }
  return { status: "active" };
}

/** Inspects a test file's `node:test` declarations and detects skipped, todo, or `.only` tests. */
export function inspectTestFile(source: string): FileInspection {
  const tokens = tokenize(source);
  const tests: DiscoveredTest[] = [];
  let hasOnly = false;

  const walk = (
    start: number,
    end: number,
    inherited: { readonly status: TestStatus; readonly detail?: string },
  ): void => {
    for (let i = start; i < end; i += 1) {
      const tok = tokens[i];
      if (tok?.kind !== "ident") continue;
      if (tok.value !== "test" && tok.value !== "it" && tok.value !== "describe" && tok.value !== "suite") continue;
      // Ignore property accesses like `t.test(...)` or `foo.describe(...)`.
      const prev = tokens[i - 1];
      if (prev?.kind === "punct" && prev.value === ".") continue;

      let modifier: "skip" | "todo" | "only" | undefined;
      let parenIndex = i + 1;
      if (
        tokens[i + 1]?.kind === "punct" &&
        tokens[i + 1]?.value === "." &&
        tokens[i + 2]?.kind === "ident" &&
        (tokens[i + 2]?.value === "skip" || tokens[i + 2]?.value === "todo" || tokens[i + 2]?.value === "only")
      ) {
        modifier = tokens[i + 2]?.value as "skip" | "todo" | "only";
        parenIndex = i + 3;
      }
      if (tokens[parenIndex]?.kind !== "punct" || tokens[parenIndex]?.value !== "(") continue;
      const closeParen = findMatching(tokens, parenIndex, "(", ")");
      if (closeParen === -1 || closeParen > end) continue;

      const args = splitArgs(tokens, parenIndex, closeParen);
      const firstArg = args[0];
      const name = firstArg?.length === 1 && firstArg[0]?.kind === "string" ? firstArg[0].value : undefined;

      let status: TestStatus = inherited.status;
      let detail: string | undefined = inherited.detail;
      if (modifier === "only") {
        hasOnly = true;
        if (status === "active") {
          status = "only";
          detail = `${tok.value}.only`;
        }
      } else if (modifier === "skip") {
        status = "skipped";
        detail = `${tok.value}.skip`;
      } else if (modifier === "todo") {
        status = "todo";
        detail = `${tok.value}.todo`;
      }

      if (args.length >= 2 && args[1]) {
        const opt = inspectOptionsObject(args[1]);
        if (opt.status === "only") hasOnly = true;
        if (status === "active" && opt.status !== "active") {
          status = opt.status;
          detail = opt.detail;
        }
      }

      const isSuite = tok.value === "describe" || tok.value === "suite";
      if (isSuite) {
        // Walk inside the suite's callback with inherited status.
        const bodyArg = args.at(-1);
        if (bodyArg && bodyArg.length > 0) {
          const nextInherited = detail === undefined ? { status } : { status, detail };
          const last = closeParen - 1;
          if (tokens[last]?.kind === "punct" && tokens[last]?.value === "}") {
            let depth = 0;
            for (let k = last; k > parenIndex; k -= 1) {
              if (tokens[k]?.kind === "punct" && tokens[k]?.value === "}") depth += 1;
              else if (tokens[k]?.kind === "punct" && tokens[k]?.value === "{") {
                depth -= 1;
                if (depth === 0) {
                  walk(k + 1, last, nextInherited);
                  break;
                }
              }
            }
          } else {
            walk(parenIndex + 1, closeParen, nextInherited);
          }
        }
        i = closeParen;
        continue;
      }

      // `test(...)` or `it(...)`
      if (status === "active" && args.length >= 2) {
        const cb = args.at(-1);
        if (cb) {
          const inner = bodySkipOrTodo(cb);
          if (inner.status !== "active") {
            status = inner.status;
            detail = inner.detail;
          }
        }
      } else if (status === "active" && args.length === 1) {
        // `test("name")` with no callback is treated as a todo test by node:test.
        status = "todo";
        detail = "no callback";
      }

      if (name !== undefined) {
        tests.push(detail === undefined ? { name, status } : { name, status, detail });
      }
      i = closeParen;
    }
  };

  walk(0, tokens.length, { status: "active" });
  return { tests, hasOnly };
}

export interface PromiseCheckResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly summaryLines: readonly string[];
}

/** Verifies every promise in `promises` against the repository rooted at `root`. */
export function verifyPromises(
  promises: readonly SecurityPromise[] = SECURITY_PROMISES,
  root: string = process.cwd(),
): PromiseCheckResult {
  const errors: string[] = [];
  const summaryLines: string[] = [
    "## Security promises",
    "",
    "| Promise | Status | Tests | Jobs |",
    "| --- | --- | ---: | --- |",
  ];
  const cache = new Map<string, FileInspection | null>();

  const inspect = (relPath: string): FileInspection | null => {
    const cached = cache.get(relPath);
    if (cached !== undefined) return cached;
    const abs = resolve(root, relPath);
    if (!existsSync(abs)) {
      cache.set(relPath, null);
      return null;
    }
    const result = inspectTestFile(readFileSync(abs, "utf8"));
    cache.set(relPath, result);
    return result;
  };

  for (const entry of promises) {
    const promiseErrors: string[] = [];
    if (entry.tests.length === 0) {
      if (entry.openGap && entry.openGap.reason.trim().length > 0) {
        summaryLines.push(`| ${entry.promise} | OPEN GAP (${entry.openGap.reason}) | 0 | — |`);
        continue;
      }
      promiseErrors.push(`${entry.id}: promise has no tests and no documented open gap`);
    }

    const jobs = new Set<CiJob>();
    for (const ref of entry.tests) {
      jobs.add(ref.job);
      const inspection = inspect(ref.file);
      if (inspection === null) {
        promiseErrors.push(`${entry.id}: missing test file ${ref.file}`);
        continue;
      }
      if (inspection.hasOnly) {
        promiseErrors.push(`${entry.id}: ${ref.file} uses .only, which skips other tests`);
      }
      const matches = inspection.tests.filter((t) => t.name === ref.test);
      if (matches.length === 0) {
        promiseErrors.push(`${entry.id}: missing test "${ref.test}" in ${ref.file}`);
        continue;
      }
      for (const match of matches) {
        if (match.status !== "active") {
          promiseErrors.push(
            `${entry.id}: test "${ref.test}" in ${ref.file} is ${match.status}${match.detail ? ` (${match.detail})` : ""}`,
          );
        }
      }
    }

    if (promiseErrors.length > 0) {
      errors.push(...promiseErrors);
      summaryLines.push(
        `| ${entry.promise} | FAILED | ${entry.tests.length} | ${[...jobs].sort().join(", ") || "—"} |`,
      );
    } else {
      summaryLines.push(`| ${entry.promise} | OK | ${entry.tests.length} | ${[...jobs].sort().join(", ")} |`);
    }
  }

  return { ok: errors.length === 0, errors, summaryLines };
}

// --- Diff secret scanning ---

export interface AddedFileLines {
  readonly file: string;
  readonly lines: readonly { readonly lineNumber: number; readonly text: string }[];
}

/** Parses unified diff (`git diff --unified=0`) into added lines per file with 1-based target line numbers. */
export function parseAddedLines(diffText: string): AddedFileLines[] {
  const files: AddedFileLines[] = [];
  let currentFile: string | undefined;
  let currentLines: { readonly lineNumber: number; readonly text: string }[] = [];
  let nextLine = 0;

  const flush = () => {
    if (currentFile !== undefined && currentLines.length > 0) {
      files.push({ file: currentFile, lines: currentLines });
    }
    currentLines = [];
  };

  for (const rawLine of diffText.split("\n")) {
    if (rawLine.startsWith("diff --git ")) {
      flush();
      currentFile = undefined;
      nextLine = 0;
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      const target = rawLine.slice(4);
      currentFile = target === "/dev/null" ? undefined : target.startsWith("b/") ? target.slice(2) : target;
      continue;
    }
    if (rawLine.startsWith("@@ ")) {
      const match = /\+(\d+)(?:,(\d+))?/.exec(rawLine);
      nextLine = match ? Number.parseInt(match[1] ?? "0", 10) : 0;
      continue;
    }
    if (currentFile !== undefined && rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      currentLines.push({ lineNumber: nextLine, text: rawLine.slice(1) });
      nextLine += 1;
    }
  }
  flush();
  return files;
}

export interface DiffFinding {
  readonly location: string;
  readonly rule: string;
}

export interface DiffScanResult {
  readonly ok: boolean;
  readonly filesScanned: number;
  readonly commitsScanned: number;
  readonly findings: readonly DiffFinding[];
  readonly error?: string;
}

/** Chunks lines so every chunk fits within `maxBytes` while preserving original line numbers. */
function chunkLines(
  lines: readonly { readonly lineNumber: number; readonly text: string }[],
  maxBytes: number,
): readonly (readonly { readonly lineNumber: number; readonly text: string }[])[] {
  const chunks: { readonly lineNumber: number; readonly text: string }[][] = [];
  let current: { readonly lineNumber: number; readonly text: string }[] = [];
  let bytes = 0;
  for (const entry of lines) {
    const lineBytes = Buffer.byteLength(entry.text, "utf8") + 1;
    if (current.length > 0 && bytes + lineBytes > maxBytes) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    current.push(entry);
    bytes += lineBytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Scans added diff lines and commit messages between `base` and `head` in `cwd` using `scanner`. */
export async function scanDiff(options: {
  readonly cwd: string;
  readonly base: string;
  readonly head: string;
  readonly scanner: Scanner;
  readonly maxChunkBytes?: number;
}): Promise<DiffScanResult> {
  const maxChunkBytes = options.maxChunkBytes ?? DEFAULT_LIMITS.maxInputBytes;
  const git = (args: readonly string[]): string =>
    execFileSync("git", args, { cwd: options.cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

  const diffText = git(["diff", "--no-ext-diff", "--no-textconv", "--unified=0", options.base, options.head]);
  const addedFiles = parseAddedLines(diffText);

  const logRaw = git(["log", "--format=%H%x00%B%x00", `${options.base}..${options.head}`]);
  const parts = logRaw.split("\0");
  const commits: { readonly sha: string; readonly message: string }[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const sha = (parts[i] ?? "").trim();
    const message = parts[i + 1] ?? "";
    if (sha.length > 0 && message.trim().length > 0) commits.push({ sha, message });
  }

  const findings: DiffFinding[] = [];

  for (const file of addedFiles) {
    for (const chunk of chunkLines(file.lines, maxChunkBytes)) {
      const payload = Buffer.from(`${chunk.map((l) => l.text).join("\n")}\n`, "utf8");
      const result = await options.scanner.scan(payload);
      if (!result.ok) {
        return {
          ok: false,
          filesScanned: addedFiles.length,
          commitsScanned: commits.length,
          findings,
          error: `${file.file}: scanner failed (${result.error.kind})`,
        };
      }
      for (const hit of result.value) {
        const mappedLine = chunk[hit.startLine - 1]?.lineNumber ?? hit.startLine;
        findings.push({ location: `${file.file}:${mappedLine}`, rule: hit.rule });
      }
    }
  }

  for (const commit of commits) {
    const payload = Buffer.from(commit.message, "utf8");
    const result = await options.scanner.scan(payload);
    if (!result.ok) {
      return {
        ok: false,
        filesScanned: addedFiles.length,
        commitsScanned: commits.length,
        findings,
        error: `commit ${commit.sha.slice(0, 12)}: scanner failed (${result.error.kind})`,
      };
    }
    for (const hit of result.value) {
      findings.push({ location: `commit ${commit.sha.slice(0, 12)}`, rule: hit.rule });
    }
  }

  return {
    ok: findings.length === 0,
    filesScanned: addedFiles.length,
    commitsScanned: commits.length,
    findings,
  };
}

function parseFlag(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "check-promises") {
    const result = verifyPromises();
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: CI runs this script directly outside Turbo.
    const summaryPath = process.env.GITHUB_STEP_SUMMARY;
    if (summaryPath) appendFileSync(summaryPath, `${result.summaryLines.join("\n")}\n\n`);
    if (!result.ok) {
      for (const error of result.errors) console.error(`security: ${error}`);
      process.exitCode = 1;
      return;
    }
    const testCount = SECURITY_PROMISES.reduce((sum, p) => sum + p.tests.length, 0);
    console.log(`security: ${SECURITY_PROMISES.length} promises verified (${testCount} active tests)`);
    return;
  }

  if (command === "scan-diff") {
    const base = parseFlag(rest, "--base");
    const head = parseFlag(rest, "--head") ?? "HEAD";
    const binaryPath = parseFlag(rest, "--scanner");
    if (!base || !binaryPath) {
      console.error("Usage: node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>");
      process.exitCode = 1;
      return;
    }
    const opened = await openScanner({ binaryPath });
    if (!opened.ok) {
      console.error(`security: could not open scanner (${opened.error.kind})`);
      process.exitCode = 1;
      return;
    }
    const result = await scanDiff({ cwd: process.cwd(), base, head, scanner: opened.value });
    if (result.error) {
      console.error(`security: ${result.error}`);
      process.exitCode = 1;
      return;
    }
    if (!result.ok) {
      for (const finding of result.findings) {
        console.error(`security: secret pattern found at ${finding.location} (${finding.rule})`);
      }
      process.exitCode = 1;
      return;
    }
    console.log(`security: diff scan clean (${result.filesScanned} files, ${result.commitsScanned} commits)`);
    return;
  }

  console.error("Expected check-promises or scan-diff");
  process.exitCode = 1;
}

if (import.meta.main) await main();
