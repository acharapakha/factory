import { homedir } from "node:os";
import { join } from "node:path";
import { ApiError, type CallOptions, createClient } from "@acharapakha/factory-contracts/sdk";
import type { Outcome, Verb } from "./index.ts";
import { digest, ID, type Intent, IntentConflict, OPERATION, receiptStore, StoreUnavailable } from "./receipt-store.ts";

type Client = ReturnType<typeof createClient>;
type Receipt = Awaited<ReturnType<Client["getCommand"]>>;
type Versions = Awaited<ReturnType<Client["getVersions"]>>;
type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

interface Binding {
  readonly baseUrl: string;
  readonly token: string;
  // A login provider should keep this directory scoped to the same principal across renewals.
  readonly stateDir: string;
}

class Refusal extends Error {
  readonly code: string;
  readonly projects: readonly string[] | undefined;

  constructor(code: string, projects?: readonly string[]) {
    super(code);
    this.code = code;
    this.projects = projects;
  }
}

export function environmentBinding(): Binding {
  const { FACTORY_API_URL, FACTORY_STATE_DIR, FACTORY_TOKEN } = process.env;
  if (!FACTORY_API_URL) throw new Refusal("client_unconfigured");
  if (!FACTORY_TOKEN?.trim()) throw new Refusal("unauthenticated");
  return { baseUrl: FACTORY_API_URL, token: FACTORY_TOKEN, stateDir: FACTORY_STATE_DIR || join(homedir(), ".factory") };
}

function supportsPublicV1(versions: Versions): boolean {
  return versions.families.some(({ family, majors }) => family === "public" && majors.includes(1));
}

function knownFailure(error: unknown, commandId: string): Outcome | undefined {
  if (error instanceof ApiError) return { status: "refused", code: error.problem.code, commandId };
  if (error instanceof Refusal) return { status: "refused", code: error.code, commandId, projects: error.projects };
  if (error instanceof StoreUnavailable) return { status: "refused", code: "receipt_store_unavailable", commandId };
  if (error instanceof IntentConflict) return { status: "refused", code: "IDEMPOTENCY_CONFLICT", commandId };
}

function receiptOutcome(receipt: Awaited<ReturnType<Client["awaitDisposition"]>>, intent: Intent): Outcome {
  if (!("projectId" in receipt) || receipt.operationName !== intent.operation || receipt.projectId !== intent.project) {
    return { status: "refused", code: "receipt_mismatch", commandId: intent.commandId };
  }
  switch (receipt.disposition) {
    case "applied": {
      if (!receipt.resultingRef) return { status: "refused", code: "receipt_mismatch", commandId: intent.commandId };
      const { kind, id } = receipt.resultingRef;
      return { status: "accepted", commandId: intent.commandId, project: intent.project, result: { kind, id } };
    }
    case "declined":
      return { status: "declined", code: receipt.decline?.code ?? "receipt_mismatch", commandId: intent.commandId };
    case "accepted":
      return { status: "pending", commandId: intent.commandId };
  }
}

export function createCommands(
  binding: () => Binding,
  { requestMs = 30_000, dispositionMs = 2_000, makeClient = createClient, openStore = receiptStore } = {},
) {
  const request = { timeoutMs: requestMs };
  const wait = { timeoutMs: dispositionMs };

  function context() {
    const { stateDir, baseUrl, token } = binding();
    const base = new URL(baseUrl).href.replace(/\/$/, "");
    const client = (projectId?: string) =>
      makeClient({
        baseUrl: base,
        token,
        ...(projectId === undefined ? {} : { projectId }),
        onDeprecation: () => {},
      });
    return { client, store: openStore(stateDir, base) };
  }

  async function discover(
    client: ReturnType<typeof context>["client"],
    project: string | undefined,
    operations: readonly string[],
  ) {
    const discovery = client();
    if (!supportsPublicV1(await discovery.getVersions(request))) throw new Refusal("unsupported_version");
    const { authorizedChoices, versions } = await discovery.getCapabilities(request);
    if (!supportsPublicV1(versions)) throw new Refusal("unsupported_version");
    if (project === undefined && authorizedChoices.length > 1) throw new Refusal("project_required", authorizedChoices);
    const selected =
      project === undefined ? authorizedChoices[0] : authorizedChoices.find((choice) => choice === project);
    if (selected === undefined) throw new Refusal("access_denied");
    const scoped = client(selected);
    const capabilities = await scoped.getProjectCapabilities(request);
    if (!supportsPublicV1(capabilities.versions)) throw new Refusal("unsupported_version");
    if (operations.some((operation) => !capabilities.operations.includes(operation))) {
      throw new Refusal("operation_unavailable");
    }
    return { client: scoped, project: selected };
  }

  return {
    async submit<Input extends Json>(command: {
      readonly commandId: string;
      readonly project: string | undefined;
      readonly operation: string;
      /** Include the route target, preconditions and payload. The credential binding is separate. */
      readonly input: Input;
      send(client: Client, id: Receipt["commandId"], input: Input, call: CallOptions): Promise<Receipt>;
    }): Promise<Outcome> {
      const { commandId, operation } = command;
      if (!ID.test(commandId)) return { status: "usage", message: "name a command ID" };
      if (!OPERATION.test(operation)) throw new Error("Invalid operation");
      const input = structuredClone(command.input);
      const fingerprint = digest(
        JSON.stringify(input, (_key, value: unknown) =>
          value !== null && typeof value === "object" && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
            : value,
        ),
      );

      try {
        const { client: makeClient, store } = context();
        const { client, project } = await discover(makeClient, command.project, [operation, "GetCommand"]);
        const intent = { commandId, operation, project, digest: fingerprint };
        await store.remember(intent);

        try {
          // A repeat invocation explicitly retries this same ID and input. The server owns deduplication.
          const receipt = await command.send(client, commandId as Receipt["commandId"], input, request);
          const outcome = receiptOutcome(receipt, intent);
          return outcome.status === "pending"
            ? receiptOutcome(await client.awaitDisposition(commandId, wait), intent)
            : outcome;
        } catch (error) {
          return knownFailure(error, commandId) ?? { status: "pending", commandId };
        }
      } catch (error) {
        return knownFailure(error, commandId) ?? { status: "refused", code: "request_failed", commandId };
      }
    },

    async lookup(commandId: string, project: string | undefined): Promise<Outcome> {
      if (!ID.test(commandId)) return { status: "usage", message: "name a command ID" };
      try {
        const { client: makeClient, store } = context();
        const intent = await store.lookup(commandId);
        if (!intent) throw new Refusal("command_not_stored");
        if (project !== undefined && project !== intent.project) throw new Refusal("receipt_mismatch");
        const { client } = await discover(makeClient, intent.project, ["GetCommand"]);
        try {
          return receiptOutcome(await client.awaitDisposition(commandId, wait), intent);
        } catch (error) {
          return knownFailure(error, commandId) ?? { status: "pending", commandId };
        }
      } catch (error) {
        return knownFailure(error, commandId) ?? { status: "refused", code: "request_failed", commandId };
      }
    },
  };
}

export function commandVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "command",
    summary: "Find the receipt for a stored command ID.",
    run: async ({ args, project }) => {
      const [id] = args;
      if (args.length !== 1 || id === undefined) return { status: "usage", message: "name a command ID" };
      return commands.lookup(id, project);
    },
  };
}
