import { describe, expect, it } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  type PlanReading,
  type PoolModel,
  type ProviderConnector,
  RuntimeFault,
} from "../../../packages/ports/src/worker-runtime/index.ts";
import { CONNECTORS, connectorCommand, githubEntry, INTERNAL, providerEntry } from "../connectors.ts";

const model: PoolModel = {
  model: "m-1",
  effort: "low",
  tier: "fast",
  strengths: [],
  description: "A model",
  beyondPlan: false,
};
const provider = (title: string, change: Partial<ProviderConnector> = {}) =>
  providerEntry({
    id: title.toLowerCase(),
    title,
    install: `Install ${title}.`,
    signIn: `Run ${title.toLowerCase()} login.`,
    find: () => "/private/program",
    models: async () => [model],
    quota: async () => ({ variant: "observed", windows: [{ limitReached: false }] }),
    open: undefined,
    ...change,
  });
const quota = (reading: PlanReading) => ({ quota: async () => reading });
const fails = (error: Error) => ({ models: () => Promise.reject(error) });
const work = "does the work of a ticket";

describe("connectors", () => {
  // Terminal and machine readers must receive the same readiness decision.
  it("each connector says whether it is ready and what to do, as text and as JSON", async () => {
    const connectors = [
      provider("Good"),
      provider("Out", fails(new RuntimeFault("auth", "login_missing"))),
      provider("Absent", { find: () => undefined }),
    ];
    expect(await connectorCommand(["list"], {}, connectors)).toBe(
      [
        `Good, ${work}: ready.`,
        `Out, ${work}: not signed in. Run out login.`,
        `Absent, ${work}: not installed. Install Absent. Run absent login.`,
      ].join("\n"),
    );
    expect(JSON.parse(await connectorCommand(["list", "--json"], {}, connectors))).toStrictEqual({
      connectors: [
        { id: "runtime-good", name: "Good", purpose: work, state: "ready" },
        { id: "runtime-out", name: "Out", purpose: work, state: "signed_out", next: "Run out login." },
        {
          id: "runtime-absent",
          name: "Absent",
          purpose: work,
          state: "not_installed",
          next: "Install Absent. Run absent login.",
        },
      ],
    });
  });

  // Why: an agent would give work to a provider that has nothing left, or tell a signed-in user to sign in again.
  it("only what is certain counts as ready or as signed out, and no error's own text is shown", async () => {
    const text = await connectorCommand(["list"], {}, [
      provider("Empty", quota({ variant: "observed", windows: [{ limitReached: false }, { limitReached: true }] })),
      provider(
        "Capped",
        quota({
          variant: "observed",
          windows: [{ kind: "usage", unit: "percent", remaining: 45.72, limitReached: false }],
        }),
      ),
      provider(
        "Uncapped",
        quota({ variant: "observed", windows: [{ kind: "usage", unit: "unknown", limitReached: false }] }),
      ),
      provider(
        "Spent",
        quota({ variant: "observed", windows: [{ kind: "usage", unit: "percent", remaining: 0, limitReached: true }] }),
      ),
      provider("Silent", quota({ variant: "unavailable" })),
      provider("Paid", { models: async () => [{ ...model, beyondPlan: true }] }),
      provider("Old", fails(new RuntimeFault("adapter_incompatible", "program_too_old"))),
      provider("Broken", fails(new Error("private text"))),
      provider("Lost", {
        find: () => {
          throw new Error("/private/path");
        },
      }),
      githubEntry(async () => ({ ok: false, code: "github_login" })),
    ]);
    const [empty, capped, uncapped, spent, silent, paid, old, broken, lost, github, ...more] = text.split("\n");
    expect(more).toStrictEqual([]);
    expect(empty).toBe(`Empty, ${work}: nothing left of its plan.`);
    expect(capped).toBe(`Capped, ${work}: ready (billed by usage, 45.72% of spending limit left).`);
    expect(uncapped).toBe(`Uncapped, ${work}: ready (billed by usage, no spending limit).`);
    expect(spent).toBe(`Spent, ${work}: nothing left of its plan (spending limit reached).`);
    expect(silent).toBe(`Silent, ${work}: ready (how much of its plan is left is unknown).`);
    expect(paid ?? "").toMatch(/not known to be ready \(its login offers no model/);
    expect(old ?? "").toMatch(/not known to be ready \(its check ended with program_too_old\)\. Update Old\.$/);
    expect(broken ?? "").toMatch(/not known to be ready \(its check ended with no_answer\)/);
    expect(lost).toBe(`Lost, ${work}: not known to be ready (its check failed).`);
    expect(github ?? "").toMatch(/not known to be ready .*gh auth login.*network/);
    expect(text).not.toMatch(/private|not signed in/);
  });

  // Local tickets should work without an external tracker.
  it("the folder of Markdown files is ready and says what the project file needs", async () => {
    const folder = CONNECTORS.filter(({ id }) => id === "tickets-folder");
    expect(await connectorCommand(["list"], {}, folder)).toMatch(
      /holds the tickets: ready\. .*connector-tickets-folder.*folder:NOTES.*allowedTeamIds: \[NOTES\]/,
    );
  });

  // Why: a new connector that nobody lists can't be found by a person or an agent.
  it("every connector's folder is in the catalogue or named as internal", () => {
    const folders = readdirSync(join(import.meta.dirname, "../../../packages/connectors"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !["node_modules", "dist", ".turbo"].includes(entry.name))
      .map(({ name }) => name);
    expect([...CONNECTORS.map(({ id }) => id), ...INTERNAL].toSorted()).toStrictEqual(folders.toSorted());
  });
});
