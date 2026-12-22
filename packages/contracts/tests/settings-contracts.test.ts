import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateCommandId, validateContract } from "../src/index.ts";
import { createClient } from "../src/sdk.ts";

function fixture(path: string): unknown {
  const document: unknown = JSON.parse(readFileSync(new URL(`../fixtures/${path}.json`, import.meta.url), "utf8"));
  assert.ok(typeof document === "object" && document !== null && "value" in document);
  return document.value;
}

function checkFixture(family: string, name: string, valid: string, invalid: string, projectId?: string) {
  const schemaId = `urn:factory:${family}:${name}:1`;
  const context = projectId === undefined ? undefined : { projectId };
  assert.equal(validateContract(schemaId, fixture(`valid/${family}/${name}/${valid}`), context).ok, true);
  assert.equal(validateContract(schemaId, fixture(`invalid/${family}/${name}/${invalid}`), context).ok, false);
}

// Why: archiving needs a proof reference specific to that action.
test("project lifecycle admits an archive with a proof reference", () => {
  checkFixture("projects", "ProjectLifecycleCommand", "archive", "archive-without-proof");
});

// Why: updates must target one project and one immutable enrollment generation.
test("enrollment control is bound to the project and generation", () => {
  checkFixture("settings", "EnrollmentControl", "verify", "other-project", "proj-1");
});

// Why: recorded enrollment evidence can expose verification status without exposing the credential.
test("enrollment checks expose only verification metadata", () => {
  checkFixture("settings", "EnrollmentCheck", "ok", "contains-secret");
});

// Why: an explanation request must select a known setting in a project.
test("explain requests use the settings catalogue", () => {
  checkFixture("settings", "SettingsExplainRequest", "project-key", "unknown-key");
});

// Why: the upload metadata identifies one authorized slot and cannot carry the upload body.
test("enrollment upload metadata carries references only", () => {
  checkFixture("settings", "EnrollmentUploadRequest", "authorized-slot", "contains-body");
});

// Why: project creation uses the existing activity payload and returns an instance receipt.
test("the SDK submits project creation through the instance command route", async (t) => {
  const commandId = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const body = {
    commandId,
    schemaId: "urn:factory:projects:CreateProjectRequest:1",
    payload: { requestId: commandId, name: "demo-project", kind: "ordinary" },
  } as const;
  const receipt = {
    instanceId: "inst-1",
    commandId,
    principalScopeId: "principal-1",
    operationName: "CreateProject",
    normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
    originalSchemaId: body.schemaId,
    actorRef: { instanceId: "inst-1", actorId: "actor-1", kind: "human" },
    acceptedAt: "2026-12-22T10:00:00.000Z",
    disposition: "accepted",
    causationRef: { variant: "root", correlationId: "corr-1" },
    servingBuild: "build-1",
  };
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const request = new Request(url, init);
    assert.equal(request.url, "https://factory.example/v1/instance/projects");
    assert.equal(request.method, "POST");
    assert.deepEqual(await request.json(), body);
    return Response.json(receipt, { status: 202 });
  });
  const client = createClient({ baseUrl: "https://factory.example", token: "example" });
  assert.deepEqual(await client.createProject(body), receipt);
  await assert.rejects(client.createProject({ ...body, payload: { ...body.payload, requestId: "other" } }), TypeError);
  assert.equal(fetch.mock.callCount(), 1);
});
