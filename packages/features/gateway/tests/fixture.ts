import { expect } from "bun:test";
import { randomBytes } from "node:crypto";
import {
  type RegisteredSchemaId,
  type ToolCatalogueEntry,
  validateFence,
  validateItemId,
  validateProjectId,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type Admission, type GatewayOptions, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

function identity() {
  const projectId = "project";
  const itemId = "item";
  const fence = { runId: "run", attemptId: "attempt", generation: 2 };
  if (!(validateProjectId(projectId) && validateItemId(itemId) && validateFence(fence))) expect.unreachable();
  return { projectId, itemId, fence };
}
const { projectId, itemId, fence } = identity();
let cleanups = new AsyncDisposableStack();

export function closeGatewayFixtures() {
  const pending = cleanups.move();
  cleanups = new AsyncDisposableStack();
  return pending.disposeAsync();
}

export const token = randomBytes(32).toString("base64url");
const hash = digestBytes(Buffer.from(token));
/** Stands for the runner's key and the address of the account. */
export const held = "owner@example.invalid";

const schemas = new Map<string, [RegisteredSchemaId, RegisteredSchemaId]>([
  ["checkpoint", ["urn:factory:tools:CheckpointInput:1", "urn:factory:tools:CheckpointResult:1"]],
  ["pipeline_ask", ["urn:factory:tools:PipelineAskInput:1", "urn:factory:tools:StagedQuestion:1"]],
  ["delegate", ["urn:factory:tools:DelegateInput:1", "urn:factory:tools:StagedDelegation:1"]],
  ["get_work_context", ["urn:factory:tools:GetWorkContextInput:1", "urn:factory:evidence:WorkContext:1"]],
  ["own_tool", ["urn:factory:tools:OwnToolInput:1", "urn:factory:tools:OwnToolResult:1"]],
  ["evidence_read", ["urn:factory:tools:EvidenceReadInput:1", "urn:factory:tools:EvidenceView:1"]],
  ["record_evidence", ["urn:factory:tools:RecordEvidenceInput:1", "urn:factory:evidence:EvidenceAcceptance:1"]],
  ["pipeline_read", ["urn:factory:tools:PipelineReadInput:1", "urn:factory:tools:DeliveryPage:1"]],
  ["pipeline_send", ["urn:factory:tools:PipelineSendInput:1", "urn:factory:tools:StagedMessage:1"]],
]);

export function entry(name: string): ToolCatalogueEntry {
  const [inputSchemaId, outputSchemaId] = schemas.get(name) ?? [
    "urn:factory:tools:PipelineReadInput:1",
    "urn:factory:tools:DeliveryPage:1",
  ];
  return {
    name,
    version: "1.0.0",
    inputSchemaId,
    outputSchemaId,
    audience: "run",
    actors: ["run"],
    effects: [],
    idempotency: ["R"],
    labels: ["D"],
    reach: ["local"],
    owner: "context",
    requiredScope: "context.read",
    failures: ["access_denied"],
    outageSafe: false,
  };
}

export const names = ["evidence_read", "get_work_context", "pipeline_read", "record_evidence"];
export function run(tools = names, hardDeny: string[] = []): Admission {
  return {
    assembly: {
      projectId,
      itemId,
      runId: fence.runId,
      attemptId: fence.attemptId,
      resolvedComponents: tools.map((family) => ({
        kind: "tool",
        family,
        version: "1.0.0",
        digest: hash,
        contractRefs: [],
        provenanceRef: "source",
        sourceRevision: "one",
      })),
      toolSchemaRefs: [
        ...new Set(
          tools.flatMap((name) => {
            const tool = entry(name);
            return [tool.inputSchemaId, tool.outputSchemaId];
          }),
        ),
      ],
    },
    fence,
    hardDeny,
  };
}

export const briefing: WorkContext = {
  projectId,
  itemRef: itemId,
  asOfRevision: "one",
  depth: "summary",
  status: "open",
  entries: [],
  approvals: [],
  omitted: [],
  summaryRefs: [],
  timelineRefs: [],
  decisions: [],
  artifactRefs: [],
  sessionRefs: [],
  pullRequestRefs: [],
  checkIns: [],
  adrRefs: [],
  knowledgeRefs: [],
  openThreads: [],
  openSteers: [],
  humanSteps: [],
  linkedItems: [],
  transcriptAvailability: [],
  labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
};
export const claim = {
  variant: "claim",
  statement: "Ready",
  basis: { variant: "unverified", verifyBy: "Run the tests" },
  evidence: [],
};

export function options(current = run()) {
  return {
    async admit(digest) {
      return digest === hash ? ok(current) : err("invalid_token");
    },
    catalogue: [...names, "pipeline_send"].map(entry),
    scanner: { scan: async () => ok([]) },
    protectedValues: [held],
    handlers: {
      get_work_context: async () => ok(briefing),
      pipeline_read: async () => ok({ items: [] }),
      record_evidence: async () =>
        ok({ variant: "committed", evidenceId: "entry", factRef: "fact", committedAt: "2026-01-01T00:00:00.000Z" }),
      evidence_read: async () => ok({ entries: [], citations: [] }),
    },
  } satisfies GatewayOptions;
}

export async function listen(opts: GatewayOptions = options()) {
  const server = await serveGateway(opts);
  cleanups.defer(() => server.close());
  return server.url;
}

export async function connect(opts: GatewayOptions = options()) {
  const url = await listen(opts);
  const client = new Client({ name: "test-host", version: "1.0.0" });
  cleanups.defer(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  return client;
}
