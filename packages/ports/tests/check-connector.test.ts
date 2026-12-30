import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { OpenWorkSource } from "@acharapakha/factory-ports/work-source/conformance";
import { open as openExample } from "../guide/work-source/conformance.ts";
import { checkConnector } from "../scripts/check-connector.ts";
import { check } from "./fixtures/check-connector.ts";
import * as faultySuite from "./fixtures/connector-faulty/conformance.ts";
import * as faultyEntry from "./fixtures/connector-faulty/index.ts";
import * as passingSuite from "./fixtures/connector-passing/conformance.ts";
import * as passingEntry from "./fixtures/connector-passing/index.ts";
import { openStandIn } from "./fixtures/stand-in.ts";
import { openInMemoryWorkSource as open } from "./fixtures/work-source-stub.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const temporary = realpathSync(mkdtempSync(join(tmpdir(), "check-connector-")));

function connectorFolder(hasSuite = true): string {
  const folder = mkdtempSync(join(temporary, "connector-"));
  if (hasSuite) writeFileSync(join(folder, "conformance.ts"), "");
  return folder;
}

const entryFor = (folder: string) => ({
  connector: { id: basename(folder), title: "Tracker", open() {} },
});

async function checkWorkSourceCases(open: OpenWorkSource) {
  let output = "";
  const status = await checkConnector(["work-source", "connector-passing", "--locked"], {
    load: async (file) => (basename(file) === "index.ts" ? passingEntry : { open }),
    writeError: (message) => {
      output += `${message}\n`;
    },
  });
  return { status, output };
}

describe("check connector", () => {
  afterAll(() => rmSync(temporary, { recursive: true, force: true }));

  it("a connector that passes ends with 0", async () => {
    const run = await check("work-source", join(FIXTURES, "connector-passing"), (file) =>
      basename(file) === "index.ts" ? passingEntry : passingSuite,
    );
    expect(run.status, run.output).toBe(0);
  });

  // Why: a tracker author needs the failed case, its expected value and the value the tracker returned.
  it("a fault ends with 1 and names its case and mismatch", async () => {
    const run = await check("work-source", join(FIXTURES, "connector-faulty"), (file) =>
      basename(file) === "index.ts" ? faultyEntry : faultySuite,
    );
    expect(run.status, run.output).toBe(1);
    expect(run.output).toMatch(/listQueue gives .*expected .*cancelled.*got .*closed/);
  });

  describe("status write-back", () => {
    // Why: a read-only connector still passes and the same report lists every unchecked behavior.
    it("reports an omitted method", async () => {
      const readOnly = await checkWorkSourceCases(open);
      expect(readOnly.status, readOnly.output).toBe(0);
      expect(readOnly.output).toBe("Not checked: writing the status back.\n");
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        const { syncIssueStatus: _, ...source } = harness.source;
        return { ...harness, source };
      });
      expect(run.status, run.output).toBe(0);
      expect(run.output).toContain("Not checked: writing the status back, an unknown kind of status.\n");
    });

    // Why: each independent fault must fail the check even when the stand-in passes its other cases.
    it.each([
      ["Refused", "refused claim dispatches"],
      ["Foreign", "foreign team dispatches"],
      ["Archived", "archived ticket dispatches"],
      ["Edited", "unexpected state dispatches"],
      ["Lost reply", "lost reply dispatches"],
      ["Success", "success read-back"],
    ] as const)("fails a stand-in that breaks %s", async (fault, diagnostic) => {
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        const original = harness.source;
        const sync = original.syncIssueStatus?.bind(original);
        if (!sync) throw new Error("The example does not offer status write-back");
        const titles = new Map<string, string>();
        return {
          ...harness,
          seedIssue: async (input) => {
            const ticket = await harness.seedIssue(input);
            titles.set(ticket.id, input.title);
            return ticket;
          },
          source: {
            ...original,
            syncIssueStatus: async (issueId, claim, writeFailed) => {
              const result = await sync(issueId, claim, writeFailed);
              if (!result.ok) return result;
              const title = titles.get(issueId);
              if (title === fault && (result.value === undefined || title === "Archived"))
                await original.updateIssueStatus({ issueId, stateId: title === "Edited" ? "open" : "done" });
              if (title === "Status" && result.value?.stateId === "open" && fault === "Lost reply")
                await original.updateIssueStatus({ issueId, stateId: "open" });
              if (result.value?.stateId === "done" && fault === "Success") return { ok: true, value: undefined };
              return result;
            },
          },
        };
      });
      expect(run.status).toBe(1);
      expect(run.output).toContain(diagnostic);
    });
  });

  describe("admission for a tracker with open and done", () => {
    const gaps = "Declared tracker gaps: audience, queueLabelNames, revisionAuthor, teamVisibility, workflowStates.";

    // Why: a real two-state tracker can be admitted and the result names its gaps and the unknown status kind it leaves unchecked.
    it("passes with all five honest gaps", async () => {
      const run = await checkWorkSourceCases(openExample);
      expect(run.status, run.output).toBe(0);
      expect(run.output.trim()).toBe(`Not checked: an unknown kind of status.\n${gaps}`);
    });

    type Source = Awaited<ReturnType<OpenWorkSource>>["source"];
    const mutations: readonly [string, string, (source: Source) => Partial<Source>][] = [
      [
        "workflowStates",
        "native workflow states",
        (source) => ({
          listWorkflowStates: async (teamId) => {
            const result = await source.listWorkflowStates(teamId);
            return result.ok
              ? {
                  ok: true,
                  value: [...result.value, { teamId, id: "invented", name: "Invented", category: "backlog" }],
                }
              : result;
          },
        }),
      ],
      [
        "revisionAuthor",
        "unattributed author",
        (source) => ({
          getIssue: async (ref) => {
            const result = await source.getIssue(ref);
            return result.ok
              ? {
                  ok: true,
                  value: {
                    ...result.value,
                    authorship: {
                      ...result.value.authorship,
                      author: { authorAccountId: "invented", actorKind: "human" },
                    },
                  },
                }
              : result;
          },
        }),
      ],
      [
        "teamVisibility",
        "initial.teamVisibility",
        (source) => ({
          liveFacts: async (target) => {
            const result = await source.liveFacts(target);
            return result.ok ? { ok: true, value: { ...result.value, teamVisibility: "private" } } : result;
          },
        }),
      ],
      [
        "audience",
        "initial.audience",
        (source) => ({
          liveFacts: async (target) => {
            const result = await source.liveFacts(target);
            return result.ok
              ? { ok: true, value: { ...result.value, audience: { memberAccountIds: [], hasGuests: false } } }
              : result;
          },
        }),
      ],
      [
        "queueLabelNames",
        "labels with two seeded labels",
        (source) => ({
          listQueue: async () => {
            const result = await source.listQueue();
            return result.ok
              ? {
                  ok: true,
                  value: {
                    ...result.value,
                    tickets: result.value.tickets.map((ticket) =>
                      ticket.title === "Labelled" ? { ...ticket, labels: ["invented"] } : ticket,
                    ),
                  },
                }
              : result;
          },
        }),
      ],
    ];

    for (const [gap, expected, mutate] of mutations) {
      // Why: a stand-in gap requires the exact honest answer and a fabricated value must fail admission.
      it(`rejects a fabricated answer for ${gap}`, async () => {
        const run = await checkWorkSourceCases(async (canaries) => {
          const harness = await openExample(canaries);
          return { ...harness, source: { ...harness.source, ...mutate(harness.source) } };
        });
        expect(run.status).toBe(1);
        expect(run.output).toContain(expected);
        expect(run.output).toContain(gaps);
      });
    }

    // Why: every ticket and comment needs an honest reason when revision authorship is unavailable.
    it("rejects missing, invented and too-specific authorship reasons", async () => {
      for (const [target, reason] of [
        ["ticket", undefined],
        ["listed ticket", "invented"],
        ["second comment", undefined],
        ["second comment", "missing_actor"],
      ] as const) {
        const run = await checkWorkSourceCases(async (canaries) => {
          const harness = await openExample(canaries);
          const { source } = harness;
          const changeReason = <T extends { authorship: { unattributedReason?: string } }>(item: T): T => ({
            ...item,
            authorship: { ...item.authorship, unattributedReason: reason },
          });
          return {
            ...harness,
            source: {
              ...source,
              async getIssue(ref) {
                const result = await source.getIssue(ref);
                if (!result.ok || target === "listed ticket" || result.value.title !== "Owner authored ticket")
                  return result;
                const issue = result.value;
                const comments = issue.comments.map((comment) =>
                  comment.body === "Unedited collaborator comment" ? changeReason(comment) : comment,
                );
                return {
                  ok: true,
                  value: target === "ticket" ? changeReason(issue) : { ...issue, comments },
                };
              },
              async listIssues(query) {
                const result = await source.listIssues(query);
                if (!result.ok || target !== "listed ticket") return result;
                return { ok: true, value: { ...result.value, issues: result.value.issues.map(changeReason) } };
              },
            },
          };
        });
        expect(run.status, target).toBe(1);
        expect(run.output).toContain("unattributedReason");
        const received = reason === "invented" ? "invalid" : reason;
        expect(run.output).toContain(`got ${received === undefined ? "undefined" : `'${received}'`}`);
      }
    });

    // Why: readiness needs a recognized actor kind, including human for tools that use a person's login.
    it("requires a recognized actor kind in shared health checks", async () => {
      for (const [actorKind, status] of [
        ["app", 0],
        ["service", 0],
        ["human", 0],
        ["invented", 1],
        [undefined, 1],
      ] as const) {
        const run = await checkWorkSourceCases(async (canaries) => {
          const harness = await openExample(canaries);
          const { source } = harness;
          return {
            ...harness,
            source: {
              ...source,
              async health() {
                const health = await source.health();
                return health.status === "ok" ? { ...health, actorKind: actorKind as "human" } : health;
              },
            },
          };
        });
        expect(run.status, run.output).toBe(status);
        if (status === 1) expect(run.output).toContain("healthy.actorKind");
      }
    });

    // Why: auto-start cannot choose a ticket safely without a scoped batch read.
    it("explains why getIssueFacts is required", async () => {
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        const { getIssueFacts: _, ...source } = harness.source;
        return { ...harness, source };
      });
      expect(run.status).toBe(1);
      expect(run.output).toContain(
        "No ticket from this tracker can start by itself without instanceId and getIssueFacts.",
      );
    });

    // Why: the same tool has the same gaps across fresh fixtures, including when a later case uses a different read.
    it("rejects a changing gap declaration", async () => {
      let first = true;
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        if (!first) return { ...harness, gaps: {} };
        first = false;
        return harness;
      });
      expect(run.status).toBe(1);
      expect(run.output).toContain("stand-in gap declaration across cases");
    });

    // Why: an archived project is excluded from selection, but an archived ticket remains readable.
    it("distinguishes an archived project ticket from a missing ticket", async () => {
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        const getIssue = harness.source.getIssue;
        return {
          ...harness,
          source: {
            ...harness.source,
            getIssue: async (ref) => {
              const result = await getIssue(ref);
              return result.ok && result.value.projectId === "archived-project"
                ? { ok: false, error: { kind: "not_found", resource: "issue", id: result.value.id } }
                : result;
            },
          },
        };
      });
      expect(run.status).toBe(1);
      expect(run.output).toContain("listQueue gives the open tickets");
      expect(run.output).toContain("not_found");
    });

    // Why: a dependency without readable state cannot be treated as proven complete.
    it("rejects completion invented for an unknown blocker", async () => {
      const run = await checkWorkSourceCases(async (canaries) => {
        const harness = await openExample(canaries);
        const listQueue = harness.source.listQueue;
        return {
          ...harness,
          source: {
            ...harness.source,
            listQueue: async () => {
              const result = await listQueue();
              return result.ok
                ? {
                    ok: true,
                    value: {
                      ...result.value,
                      tickets: result.value.tickets.map((ticket) => ({
                        ...ticket,
                        dependsOn: ticket.dependsOn.map((blocker) =>
                          blocker.state === "unknown" ? { ...blocker, state: "closed" } : blocker,
                        ),
                      })),
                    },
                  }
                : result;
            },
          },
        };
      });
      expect(run.status).toBe(1);
      expect(run.output).toMatch(/listQueue gives the open tickets.*unknown.*closed/);
    });

    const rejected = [
      ["create_issue_leaks_access_token_on_post_commit_error", "leaked a secret canary"],
      ["sends_issue_again_after_lost_reply", "post-commit response loss must dispatch"],
      ["queue_shows_foreign_tickets", "listQueue gives the open tickets"],
    ] as const;
    for (const [fault, expected] of rejected) {
      // Why: smaller tracker admission still catches secret leaks, write redispatch and foreign queue entries.
      it(`still rejects ${fault}`, async () => {
        const run = await checkWorkSourceCases((canaries) => open(canaries, { faults: [fault] }));
        expect(run.status).toBe(1);
        expect(run.output).toContain(expected);
      });
    }
  });

  // Why: formatting a large value with shared branches must finish within the ordinary test budget.
  it("bounds the inspection of a large shared value", async () => {
    let shared: unknown = "x".repeat(1_000);
    for (let depth = 0; depth < 6; depth++) shared = [shared, shared, shared, shared];

    const run = await checkWorkSourceCases(async (canaries) => {
      const harness = await open(canaries);
      const capabilities = harness.source.capabilities();
      harness.source.capabilities = () => ({ ...capabilities, port: shared as "work-source" });
      return harness;
    });
    expect(run.status).toBe(1);
    expect(run.output).toMatch(/caps\.port: expected 'work-source', got (?=.{1,74}$)\[.*\[Array\]/m);
  });

  // Why: the checker's diagnostics must be safe to print in a terminal.
  it("escapes control and text-direction characters in an error message", async () => {
    const run = await checkWorkSourceCases(() => {
      throw new Error("bad\u001b[31m\u202e\nnext\u2028line");
    });
    expect(run.status).toBe(1);
    expect(run.output).toMatch(/got bad\\(?:x1[bB]|u001[bB])\[31m\\u202e\\nnext\\u2028line\n/);
    expect(run.output.replaceAll("\n", "")).not.toMatch(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u);
  });

  // Why: a failure whose message cannot be read must still leave the remaining cases runnable.
  it("keeps checking after an error message getter throws", async () => {
    const unreadable = new Error();
    Object.defineProperty(unreadable, "message", {
      get() {
        throw new Error("message getter threw");
      },
    });
    let calls = 0;
    const run = await checkWorkSourceCases((canaries) => {
      calls++;
      if (calls === 1) throw unreadable;
      if (calls === 2) throw new Error("another case ran");
      return open(canaries);
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain("got a value that can't be shown\n");
    expect(run.output).toContain("got another case ran\n");
    expect(calls).toBeGreaterThan(2);
  });

  // Why: a missing stand-in hook belongs in conformance.ts, so the connector author needs that location.
  it("names the function missing from the stand-in", async () => {
    const folder = join(FIXTURES, "connector-passing");
    const run = await check("work-source", folder, (file) =>
      basename(file) === "index.ts"
        ? passingEntry
        : {
            open: async (canaries: Parameters<typeof open>[0]) => {
              const harness = await open(canaries);
              Object.defineProperty(harness, "setTeamLiveState", { value: undefined });
              return harness;
            },
          },
    );
    expect(run.status).toBe(1);
    expect(run.output).toContain(
      "liveFacts is uncached and fails closed to unknown on faults, truncation or scope denial — the stand-in in conformance.ts lacks the function setTeamLiveState.",
    );
  });

  it("a work-source without a plain connector export is refused before the suite", async () => {
    const folder = connectorFolder();
    class Tracker {
      id = "tracker";
      title = "Tracker";
      open() {}
    }
    for (const entry of [{ open }, { connector: { id: "tracker", title: "Tracker" } }, { connector: new Tracker() }]) {
      const loaded: string[] = [];
      const run = await check("work-source", folder, (file) => {
        loaded.push(basename(file));
        return basename(file) === "index.ts" ? entry : { open };
      });
      expect(run.status, run.output).toBe(1);
      expect(run.output).toBe(
        `${join(folder, "index.ts")} must export a plain object \`connector\` with id, title and open.\n`,
      );
      expect(loaded).toEqual(["index.ts"]);
    }
  });

  it("a work-source with a different connector id is refused before the suite", async () => {
    const folder = connectorFolder();
    const entry = entryFor("another-tracker");
    const loaded: string[] = [];
    const run = await check("work-source", folder, (file) => {
      loaded.push(basename(file));
      return basename(file) === "index.ts" ? entry : { open };
    });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toBe(`${join(folder, "index.ts")} must use the folder name as its connector id.\n`);
    expect(loaded).toEqual(["index.ts"]);
  });

  function runtimeFolder() {
    const folder = join(connectorFolder(false), "local-agent");
    mkdirSync(folder);
    writeFileSync(join(folder, "conformance.ts"), "");
    return folder;
  }

  const providerEntry = (folder: string) => ({
    ...entryFor(folder).connector,
    install: "Install it.",
    signIn: "Sign in to it.",
    find: (env: Record<string, string>) => (env.PATH === "/bin" ? "/bin/agent" : undefined),
    models() {
      throw new Error("models must be skipped");
    },
    quota() {
      throw new Error("quota must be skipped");
    },
  });

  // Why: the local check still exercises runtime and provider cases that need only a stand-in.
  it("a worker runtime is checked against its own suite", async () => {
    const folder = runtimeFolder();
    const connector = providerEntry(folder);
    const run = await check("worker-runtime", folder, (file) => {
      if (basename(file) === "index.ts") return { connector };
      expect(basename(file)).toBe("conformance.ts");
      return {
        open: async () => openStandIn("lines"),
        provider: () => ({
          connector,
          env: { PATH: "/bin" },
          signOut() {
            throw new Error("signed out must be skipped");
          },
        }),
      };
    });
    expect(run.status, run.output).toBe(0);
    expect(run.output).toBe("Not checked: models, signed out, quota.\n");
  });

  // Why: a provider author needs to see which exit failed and what its stand-in returned.
  it("reports the expected and returned values for a provider step", async () => {
    const folder = join(FIXTURES, "connector-passing");
    const connector = providerEntry(folder);
    let failed = false;
    const run = await check("worker-runtime", folder, (file) =>
      basename(file) === "index.ts"
        ? { connector }
        : {
            open: async () => openStandIn("lines"),
            provider: () => ({
              connector: { ...connector, ask: async () => (failed ? "unexpected answer" : "answer") },
              env: { PATH: "/bin" },
              signOut() {},
              failQuestion() {
                failed = true;
              },
            }),
          },
    );
    expect(run.status).toBe(1);
    expect(run.output).toContain(
      "a short question requires a successful exit — failed exit: expected undefined, got 'unexpected answer'",
    );
  });

  // Why: a real program must stay outside the lock even when a provider case calls into the stand-in.
  it("a worker runtime fails if it attempts to start a program while checked", async () => {
    const folder = runtimeFolder();
    const connector = providerEntry(folder);
    const run = await check("worker-runtime", folder, (file, locked) =>
      basename(file) === "index.ts"
        ? { connector }
        : {
            open: async () => openStandIn("lines"),
            provider: () => ({ connector: { ...connector, find: locked.startProgram }, env: {} }),
          },
    );
    expect(run.status).toBe(1);
    expect(run.output).toContain("Starting a program is restricted");
  });

  // Why: a provider must present the same named export and ID at check and startup.
  it("refuses a worker runtime without its named export or with another ID", async () => {
    const folder = runtimeFolder();
    for (const [entry, message] of [
      [{ open }, "must export a plain object `connector` with id, title and open."],
      [{ connector: providerEntry("another-provider") }, "must use the folder name as its connector id."],
    ] as const) {
      const run = await check("worker-runtime", folder, (file) => {
        expect(basename(file)).toBe("index.ts");
        return entry;
      });
      expect(run.status).toBe(1);
      expect(run.output).toBe(`${join(folder, "index.ts")} ${message}\n`);
    }
  });

  it("an unknown kind is refused with the known ones", async () => {
    const run = await check("calendar", join(FIXTURES, "connector-passing"), () => expect.unreachable());
    expect(run.status).toBe(1);
    expect(run.output).toMatch(/known kinds are: work-source, worker-runtime, code-host\./);
  });

  it("a missing or unloadable conformance.ts is one sentence", async () => {
    const missing = await check("work-source", connectorFolder(false), () => expect.unreachable());
    expect(missing.status).toBe(1);
    expect(missing.output).toMatch(/^There is no conformance\.ts in .*\.\n$/);

    const folder = connectorFolder();
    const unloadable = await check("work-source", folder, (file) => {
      if (basename(file) === "index.ts") return entryFor(folder);
      throw new Error(`Cannot find package 'left-pad' imported from ${file}`);
    });
    expect(unloadable.status).toBe(1);
    expect(unloadable.output).toMatch(/^Could not load .*: Cannot find package 'left-pad' imported from .*\n$/);

    const lines = await check("work-source", folder, (file) => {
      if (basename(file) === "index.ts") return entryFor(folder);
      throw new Error("first line\n  second line");
    });
    expect(lines.status).toBe(1);
    expect(lines.output).toMatch(/^Could not load .*: first line second line\n$/);
  });

  it("a connector can't read another file, not even through a link", async () => {
    const other = join(temporary, "other.txt");
    writeFileSync(other, "not for the connector");
    const reader = connectorFolder();
    const read = await check("work-source", reader, (file, locked) => {
      if (basename(file) === "index.ts") return entryFor(reader);
      locked.assertReadable(other);
      return { open };
    });
    expect(read.status).toBe(1);
    expect(read.output).toMatch(/Could not load .*restricted/);

    symlinkSync(other, join(reader, "link"));
    const linked = await check("work-source", reader, () => expect.unreachable());
    expect(linked.status).toBe(1);
    expect(linked.output).toMatch(/link is a symbolic link/);
  });

  it("a caller's own --permission doesn't stand in for the locked process", async () => {
    const reader = connectorFolder();
    const flags = ["--permission", "--allow-fs-read=*"];
    const env = { CALLER_VARIABLE: "not for the connector" };

    const run = await check(
      "work-source",
      reader,
      (file, locked) => {
        if (locked.env.CALLER_VARIABLE !== undefined) throw new Error("the variable is visible");
        return basename(file) === "index.ts" ? entryFor(reader) : { open };
      },
      { flags: [...flags, "--allow-child-process"], env },
    );
    expect(run.status, run.output).toBe(0);

    const forbidden = await check("work-source", reader, () => expect.unreachable(), { flags, env });
    expect(forbidden.status, forbidden.output).toBe(1);
    expect(forbidden.output).toMatch(/^Node's permissions don't let this script start its locked process\.\n$/);
  });

  it("a folder whose path holds a * is refused", async () => {
    const folder = join(connectorFolder(false), "any*");
    mkdirSync(folder);
    writeFileSync(join(folder, "conformance.ts"), "export const open = () => {};");

    const run = await check("work-source", folder, () => expect.unreachable());
    expect(run.status, run.output).toBe(1);
    expect(run.output).toMatch(/^.*any\* can't be locked: .*\.\n$/);
  });

  it("a connector with a package in its own node_modules is refused", async () => {
    const folder = connectorFolder();
    const installed = join(folder, "node_modules", "left-pad");
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, "index.js"), "");

    const run = await check("work-source", folder, () => expect.unreachable());
    expect(run.status, run.output).toBe(1);
    expect(run.output).toMatch(/^.*node_modules can't be there: .*\.\n$/);
  });
});
