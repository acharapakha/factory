import { afterEach, expect, it } from "bun:test";
import { api, cli, closeCliFixtures, factoryEnvironment } from "./cli-fixture.ts";
import { connectTools } from "./tool-client.ts";

afterEach(closeCliFixtures);

// Why: A choice is installation-wide and must remain visible even when the tracker has no queue.
it("keeps an automatic update out of what waits for the owner, never offering an agent tool", async () => {
  const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
  const projectId = "proj-1";
  const notice = { running: "abc", available: "d".repeat(40), changes: ["Faster reads"], staysOpen: [] };
  let choice: string | undefined;
  let busy = true;
  const baseUrl = api(async (request, response) => {
    const send = (value: object, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    switch (request.url) {
      case "/versions":
        return send(versions);
      case "/v1/capabilities":
        return send({
          versions,
          authorizedChoices: [projectId],
          operations: ["ChooseNewVersion", "GetNewVersion", "ListInstanceProjects"],
        });
      case "/v1/instance/projects":
        return send({ projects: [], acceptsProjects: true });
      case "/v1/projects/proj-1/capabilities":
        return send({
          versions,
          projectId,
          name: "example",
          channels: [],
          operations: ["GetAdmission", "GetTicketQueue"],
        });
      case "/v1/projects/proj-1/tickets":
        return send({ projectId, asking: false });
      case "/v1/projects/proj-1/admission":
        return send({ projectId, mode: "auto", draining: false, revision: 1, maxOpen: 1, activeItemIds: [] });
      case "/v1/instance/new-version": {
        const input =
          request.method === "POST" ? JSON.parse(Buffer.concat(await request.toArray()).toString()) : undefined;
        if (input) choice = input.choice === "cancel" ? undefined : input.choice;
        const waiting = choice === "once-idle" && busy;
        const answer = {
          ...notice,
          choice,
          state: waiting ? "waiting" : choice ? "due" : "available",
          waitingFor: waiting ? [{ projectId, itemId: "one", ticket: "EX-1" }] : [],
          sentence: waiting
            ? "New starts are paused for the update. Waiting for EX-1."
            : choice
              ? "The factory is updating now. Running agents are interrupted twice within a minute or two. Open tickets go on after the restart."
              : "New version available.",
        };
        return input ? send({ requestId: input.requestId, answer }, 202) : send(answer);
      }
      default:
        throw new Error("Unexpected request");
    }
  });
  const env = await factoryEnvironment(baseUrl);
  const run = async (...args: string[]) => {
    const result = await cli(env, args);
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  };
  expect(await run("new-version")).toContain("Faster reads");
  expect(await run("project", "list")).toContain("New version available");
  expect(await run("new-version", "once-idle")).toContain("EX-1");
  for (const args of [["queue"], ["admission", "status"]])
    expect(await run(...args)).toMatch(/paused for the update.*Waiting for EX-1.*new-version cancel\s*$/);
  busy = false;
  expect(await run("waiting")).not.toContain("updating");
  expect(await run("waiting", "--json")).not.toContain("newVersion");
  expect(await run("new-version", "now")).toContain("Running agents are interrupted twice within a minute or two.");
  expect(await run("new-version", "cancel")).toContain("New version available");
  const client = await connectTools(env);
  try {
    expect((await client.listTools()).tools.some((tool) => /version|update/.test(tool.name))).toBe(false);
  } finally {
    await client.close();
  }
});
