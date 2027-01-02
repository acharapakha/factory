import { describe, expect, it } from "bun:test";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import inventory from "../fixtures/valid/projects/InstanceProjects/projects-and-requests.json" with { type: "json" };
import input from "../fixtures/valid/projects/RequestProjectInput/docs.json" with { type: "json" };
import {
  checkRules,
  validateContract,
  validateInstanceProjects,
  validateProjectRepository,
  validateProjectTeamName,
  validateRequestProjectInput,
} from "../src/index.ts";

const schemaId = "urn:factory:projects:InstanceProjects:1";
const list = (projects: unknown[], options: object = { acceptsProjects: true }) =>
  validateContract(schemaId, { ...options, projects }).ok;
const projectId = "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc";
const row = { name: "docs", state: "starting", projectId };
const { repository, linearTeam, requestId } = input.value;
const requested = { repository, linearTeam };
const request = { name: "docs", state: "checking", ...requested };
const found = inventory.value.projects.find((project) => project.found)?.found;
expect(found).toBeTruthy();

describe("project requests", () => {
  // Why: the cross-project exception belongs to an instance inventory outside an explicit project scope.
  it("instance inventory rules also apply without a schema context and inside facts", () => {
    const fact = (value: unknown) => ({ variant: "fact", factType: "projects", data: { schemaId, value } });
    expect(checkRules(inventory.value)).toStrictEqual([]);
    expect(checkRules(fact(inventory.value))).toStrictEqual([]);
    expect(checkRules({ inventory: inventory.value }).some(({ rule }) => rule === "ref-in-project")).toBeTruthy();
    expect(checkRules(inventory.value, { projectId }).some(({ rule }) => rule === "ref-in-project")).toBeTruthy();
    const invalid = { acceptsProjects: false, projects: [{ ...request, state: "refused", projectId: "project-1" }] };
    const violations = (value: unknown) =>
      checkRules(value)
        .filter(({ rule }) => rule === "instance-projects")
        .map(({ path }) => path);
    const paths = ["/closedBecause", "/projects/0/projectId", "/projects/0/problem"];
    expect(violations(invalid)).toStrictEqual(paths);
    expect(violations(fact(invalid))).toStrictEqual(paths.map((path) => `/data/value${path}`));
  });

  // Why: The queue reason tells the caller whether to wait or act.
  it("only a closed queue gives a reason and it must give one", () => {
    expect(list([])).toBeTruthy();
    for (const closedBecause of ["maintenance", "restart_needed", "launcher_gone"]) {
      expect(list([], { acceptsProjects: false, closedBecause })).toBeTruthy();
      expect(!list([], { acceptsProjects: true, closedBecause })).toBeTruthy();
    }
    expect(!list([], { acceptsProjects: false })).toBeTruthy();
  });

  // Why: A repository accepted at intake must still be discoverable.
  it("requests and discovery accept the same repository and Linear team spellings", () => {
    const repository = `https://github.com/${"a".repeat(37)}-b/${"b".repeat(100)}.GiT/`;
    const linearTeam = `👩‍💻${"🛠".repeat(97)}`;
    expect(validateRequestProjectInput({ ...input.value, repository, linearTeam })).toBeTruthy();
    expect(
      list([{ ...row, ...requested, found: { ...found, repository, team: { key: "_DOC", name: linearTeam } } }]),
    ).toBeTruthy();
    for (const address of ["a-/b", "a--b/c", "a/.git", "a/...git/", "a/b.git.GIT", "a/b//"]) {
      expect(!validateRequestProjectInput({ ...input.value, repository: address }), address).toBeTruthy();
      expect(!list([{ ...row, ...requested, found: { ...found, repository: address } }]), address).toBeTruthy();
    }
    for (const name of [" Docs", "Docs\uFEFF", "A\u2029B", "A\ud800", `${linearTeam}!`]) {
      expect(!validateRequestProjectInput({ ...input.value, linearTeam: name })).toBeTruthy();
      expect(!list([{ ...row, ...requested, found: { ...found, team: { key: "DOC", name } } }])).toBeTruthy();
    }
  });

  // Why: The owner needs the selected configuration without private credentials.
  it("discovery reports copied effort and work type and the approved network hosts", () => {
    const accepts = (fields: object) => list([{ ...row, ...requested, found: { ...found, ...fields } }]);
    expect(accepts({ workType: "ticket", effort: "medium" })).toBeTruthy();
    expect(accepts({ approvedHosts: ["docs.example.org"] })).toBeTruthy();
    const invalid = [
      { repository: "acme/.." },
      { account: "not a login" },
      { baseBranch: "refs/heads/main" },
      { team: { key: "A B", name: "Docs" } },
      { model: "two words" },
      { effort: "two words" },
      { effort: undefined },
      { workType: "two words" },
      { allowedHosts: ["docs.example.org"] },
      { approvedHosts: ["https://docs.example.org"] },
      { skippedPaths: ["   "] },
      { skippedPaths: ["tools/\nrelease"] },
      { skippedPaths: undefined },
      { workType: undefined },
    ];
    expect(invalid.filter(accepts)).toStrictEqual([]);
  });

  // Why: The owner needs to know which existing project blocks the request.
  it("conflicts identify the other project by name", () => {
    for (const code of ["name_in_use", "repository_in_use", "team_in_use"]) {
      const refused = { ...request, state: "refused" };
      const problem = { step: "checking", code };
      expect(list([{ ...refused, problem: { ...problem, subject: "factory" } }])).toBeTruthy();
      // The caller may not see the project that has the repository or team. The name is what they asked for.
      expect(list([{ ...refused, problem }])).toBe(code !== "name_in_use");
      expect(!list([{ ...refused, problem: { ...problem, subject: "api_v2.yaml" } }])).toBeTruthy();
    }
  });

  // Why: A problem on an unrelated state would mislead the caller.
  it("only refused, down and setting-up rows can carry their applicable problem", () => {
    const accepts = (state: string, code: string, step = "checking", extra = {}) =>
      list([{ ...row, ...requested, state, problem: { step, code, ...extra } }]);
    expect(accepts("setting_up", "database_unavailable")).toBeTruthy();
    expect(accepts("down", "name_in_use", "checking", { subject: "factory" })).toBeTruthy();
    expect(accepts("down", "setup_failed", "repository_copy")).toBeTruthy();
    expect(accepts("refused", "setup_failed")).toBeTruthy();
    expect(!accepts("down", "setup_failed")).toBeTruthy();
    expect(!accepts("down", "team_not_found")).toBeTruthy();
    expect(!accepts("setting_up", "setup_failed")).toBeTruthy();
    expect(!accepts("refused", "database_unavailable")).toBeTruthy();
    // A code that the rules don't know would pass here.
    for (const code of instanceApi.components.schemas.ProjectRequestProblemCode_v1["x-extensible-enum"])
      expect(!accepts("ready", code), code).toBeTruthy();
    for (const state of ["checking", "starting", "ready", "paused", "archived"])
      expect(!accepts(state, "repository_not_found"), state).toBeTruthy();
  });

  // Why: work without a ticket has only an ID of the factory's own, which nobody can look up in the tracker.
  it("a ticket in the way is named by its key only", () => {
    const accepts = (ticket: string) =>
      list([{ ...request, state: "refused", problem: { step: "checking", code: "ticket_open", ticket } }]);
    expect(accepts("DOC-12")).toBeTruthy();
    expect(!accepts(projectId)).toBeTruthy();
  });

  // Why: The client must be able to address each project unambiguously.
  it("addressable projects require UUIDs and the list cannot repeat either ID", () => {
    for (const state of ["setting_up", "starting", "ready", "down", "paused", "archived"]) {
      expect(!list([{ ...request, state }]), state).toBeTruthy();
      expect(list([{ ...request, state, projectId }]), state).toBeTruthy();
    }
    expect(!list([row, { ...row, name: "other" }])).toBeTruthy();
    expect(
      !list([
        { ...request, requestId },
        { ...request, requestId, name: "other" },
      ]),
    ).toBeTruthy();
    expect(list([request, { ...request, name: "other" }])).toBeTruthy();
  });

  // A project's file knows its teams only by their IDs, so a request to change it can't name one.
  it("a request gives both its submitted repository and team, or only the project that it changes", () => {
    expect(list([request])).toBeTruthy();
    const change = { name: "docs", state: "checking", projectId, changeOf: projectId };
    const refused = { name: "docs", state: "refused", problem: { step: "checking", code: "ticket_open" } };
    // A project can have refused changes beside the one that is under way.
    expect(list([change, { ...refused, changeOf: projectId }, { ...refused, changeOf: projectId }])).toBeTruthy();
    expect(!list([{ ...change, changeOf: undefined }])).toBeTruthy();
    expect(!list([refused])).toBeTruthy();
    expect(!list([{ ...change, ...requested }])).toBeTruthy();
    expect(!list([{ ...change, projectId: undefined }])).toBeTruthy();
    for (const state of ["ready", "down", "paused", "archived"])
      expect(!list([{ ...change, state }]), state).toBeTruthy();
    expect(!list([{ ...change, changeOf: "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc" }])).toBeTruthy();
    expect(!list([{ ...refused, projectId, changeOf: projectId }])).toBeTruthy();
    expect(list([{ ...row, requestId }])).toBeTruthy();
    expect(!list([{ ...request, linearTeam: undefined }])).toBeTruthy();
    expect(!list([{ ...request, repository: undefined }])).toBeTruthy();
    expect(!list([{ ...row, found }])).toBeTruthy();
  });

  // Why: The add discovery summary cannot carry a resolved team in a change reply.
  it("allows the discovery summary on an add and refuses it on a change", () => {
    expect(list([{ ...row, ...requested, found }])).toBeTruthy();
    const change = { ...row, changeOf: projectId };
    expect(list([change])).toBeTruthy();
    expect(list([{ ...change, found }])).toBeFalsy();
  });

  // Why: A choice is actionable only if it identifies distinct teams.
  it("ambiguity provides at least two distinct team keys and only team lookup problems can carry matches", () => {
    const docs = { key: "DOC", name: "Docs" };
    const other = { key: "DOCS", name: "Other Docs" };
    const accepts = (code: string, matches?: unknown[]) =>
      list([{ ...request, state: "refused", problem: { step: "checking", code, matches } }]);
    expect(accepts("team_ambiguous", [docs, other])).toBeTruthy();
    expect(accepts("team_not_found", [other])).toBeTruthy();
    expect(!accepts("team_ambiguous")).toBeTruthy();
    expect(!accepts("team_ambiguous", [docs])).toBeTruthy();
    expect(!accepts("team_ambiguous", [docs, other, { ...other, key: docs.key }])).toBeTruthy();
    expect(!accepts("repository_not_found", [other])).toBeTruthy();
  });

  // Why: allErrors runs the pattern after maxLength fails, so a length-only bound would still scan a long string.
  it("discovery patterns bound the length they accept", () => {
    expect(instanceApi.components.schemas.ProjectRepository_v1.pattern).toMatch(/\(\?!\.\{0,100\}/);
    expect(!validateProjectRepository(`a/${"b".repeat(4096)}`)).toBeTruthy();
    expect(validateProjectRepository.errors?.some(({ keyword }) => keyword === "maxLength")).toBeTruthy();
    expect(!validateProjectTeamName(`A${" ".repeat(4096)}B`)).toBeTruthy();
    expect(validateProjectTeamName.errors?.some(({ keyword }) => keyword === "pattern")).toBeTruthy();
    const withPath = (path: string) => ({
      acceptsProjects: true,
      projects: [{ ...row, ...requested, found: { ...found, skippedPaths: [path] } }],
    });
    expect(validateInstanceProjects(withPath("é".repeat(1024)))).toBeTruthy();
    expect(!validateInstanceProjects(withPath("é".repeat(1025)))).toBeTruthy();
    expect(validateInstanceProjects.errors?.some(({ keyword }) => keyword === "pattern")).toBeTruthy();
  });

  // Why: An older client must keep listing projects after a server upgrade.
  it("the list includes later lifecycle states and a refusal names its problem", () => {
    for (const state of ["paused", "archived"]) expect(list([{ ...row, state }])).toBeTruthy();
    expect(!list([{ ...row, projectId: "project-1" }])).toBeTruthy();
    const refused = { ...request, state: "refused" };
    expect(!list([refused])).toBeTruthy();
    const accepts = (code: string) => list([{ ...refused, problem: { step: "checking", code } }]);
    expect(accepts("passthrough_on")).toBeTruthy();
    expect(accepts("project_files_invalid")).toBeTruthy();
  });

  // Why: Running projects report their active reach and any pending file difference without exposing hosts to restricted callers.
  it("validates running project internet reach and pending file differences", () => {
    const readyRow = { name: "docs", state: "ready", projectId };
    const waitingModels = { name: "docs", state: "checking", projectId, changeOf: projectId, modelPoolWaiting: true };
    const manyHosts = Array.from({ length: 16 }, (_, i) => `host-${i}.example.org`);
    expect(list([{ ...readyRow, network: { current: { internet: "open" } } }])).toBeTruthy();
    expect(list([{ ...readyRow, network: { current: { internet: "listed" } } }])).toBeTruthy();
    expect(list([{ ...readyRow, network: { current: { internet: "listed", allowedHosts: manyHosts } } }])).toBeTruthy();
    expect(
      list([
        {
          ...waitingModels,
          network: {
            current: { internet: "listed", allowedHosts: ["registry.npmjs.org"] },
            next: { internet: "open" },
          },
        },
      ]),
    ).toBeTruthy();

    for (const state of ["starting", "down", "paused", "archived"])
      expect(list([{ ...row, state, network: { current: { internet: "open" } } }])).toBeFalsy();
    expect(list([{ ...request, network: { current: { internet: "open" } } }])).toBeFalsy();
    expect(list([{ ...readyRow, network: { current: { internet: "open", allowedHosts: [] } } }])).toBeFalsy();
    expect(
      list([
        {
          ...readyRow,
          network: {
            current: { internet: "listed", allowedHosts: ["registry.npmjs.org"] },
            next: { internet: "open", allowedHosts: [] },
          },
        },
      ]),
    ).toBeFalsy();
    expect(
      list([
        {
          ...readyRow,
          network: {
            current: { internet: "listed", allowedHosts: ["registry.npmjs.org"] },
            next: { internet: "listed" },
          },
        },
      ]),
    ).toBeFalsy();
    expect(
      list([
        {
          ...readyRow,
          network: {
            current: { internet: "listed" },
            next: { internet: "open" },
          },
        },
      ]),
    ).toBeFalsy();
    expect(
      list([
        {
          ...readyRow,
          network: {
            current: { internet: "listed", allowedHosts: ["a.example.org", "b.example.org"] },
            next: { internet: "listed", allowedHosts: ["b.example.org", "a.example.org"] },
          },
        },
      ]),
    ).toBeFalsy();
  });
});
