import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { question, type Register } from "../../../apps/api/src/bindings/incident-case.ts";
import { places } from "../factory.ts";
import { confirmIncident, incidentApproval, quarantine } from "../incident.ts";
import { registerPath, requireClear } from "../maintenance.ts";
import { cleanHomes, home } from "./home.ts";

describe("incident", () => {
  afterEach(cleanHomes);

  // A repeated detection invalidates the question even without Docker or a database.
  it("only a current answer clears its detection and removal keeps the stop", () => {
    const at = places(home());
    const file = registerPath(at);
    const read = (): Register => JSON.parse(readFileSync(file, "utf8"));
    const id = crypto.randomUUID(),
      other = crypto.randomUUID(),
      project = crypto.randomUUID();
    expect(() => quarantine(at, [project, id, "private value"])).toThrow();
    expect(existsSync(file)).toBe(false);
    const args = ["false-positive", id];
    quarantine(at, [project, id, "empty"]);
    const before = question(read(), args).scope;
    quarantine(at, [project, id, "empty"]);
    expect(() => confirmIncident(at, args, before)).toThrow();
    expect(() => requireClear(at)).toThrow();
    const answer = (args: string[]) => confirmIncident(at, args, question(read(), args).scope);
    answer(args);
    requireClear(at);
    quarantine(at, [project, other, "empty"]);
    answer(["rotation", other, "2020-01-01T00:00:00.000Z", crypto.randomUUID()]);
    answer(["confirm", other, "empty"]);
    expect(() => requireClear(at)).toThrow();
    expect(read().cases?.map((c) => c.tag)).toEqual(["cleared_false_positive", "rotated_verified"]);
  });

  // A missing file could hide the owner's code requirement.
  it("incident approval requires every nonarchived project", () => {
    const states = new Map([
      ["one", { lifecycle: "active" }],
      ["two", { lifecycle: "suspended" }],
    ]);
    const projects = [{ projectId: "one", approvalCode: false }];
    expect(() => incidentApproval(states, projects, "two")).toThrow();
    expect(incidentApproval(states, [...projects, { projectId: "two", approvalCode: true }], "one")).toBe(true);
    states.set("two", { lifecycle: "archived" });
    expect(incidentApproval(states, projects, "one")).toBe(false);
  });
});
