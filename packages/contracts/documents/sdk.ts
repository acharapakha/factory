// Generated from http/operations.yaml. Do not edit.
import type { SpendRollup, WorkContext } from "../generated/index.ts";
import { validateVersionsResponse } from "../generated/validators/bootstrap.js";
import { validateCommandReceipt, validateMachineCommandReceipt } from "../generated/validators/commands.js";
import { validateWorkContext } from "../generated/validators/evidence.js";
import { validateSpendRollup } from "../generated/validators/usage.js";
import { type CallOptions, type ClientOptions, poll, segment, transport } from "../src/http.ts";

export function createClient(options: ClientOptions) {
  const { projectId, signal: clientSignal } = options;
  const request = transport(options);
  const operations = {
    async getVersions(call?: CallOptions) {
      return request("/versions", "GET", 200, validateVersionsResponse, call);
    },
    async getWorkContext(id: string, depth: WorkContext["depth"], call?: CallOptions) {
      if (!Number.isInteger(depth) || depth < 0 || depth > 16) throw new TypeError("Invalid request");
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/context?depth=${depth}`,
        "GET",
        200,
        validateWorkContext,
        call,
        (result) => result.itemRef === id && result.depth === depth,
      );
    },
    async getSpend(id: string, scope: SpendRollup["scope"], call?: CallOptions) {
      if (!["own", "chain"].includes(scope)) throw new TypeError("Invalid request");
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/spend?scope=${scope}`,
        "GET",
        200,
        validateSpendRollup,
        call,
        (result) => result.rootItemId === id && result.scope === scope,
      );
    },
    async getCommand(commandId: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/commands/${segment(commandId)}`,
        "GET",
        200,
        validateCommandReceipt,
        call,
        (result) => result.commandId === commandId,
      );
    },
    async getMachineCommand(commandId: string, call?: CallOptions) {
      return request(
        `/v1/instance/commands/${segment(commandId)}`,
        "GET",
        200,
        validateMachineCommandReceipt,
        call,
        (result) => result.commandId === commandId,
      );
    },
  };
  function awaitDisposition(commandId: string, call?: CallOptions) {
    return projectId === undefined
      ? poll((signal) => operations.getMachineCommand(commandId, { signal }), clientSignal, call)
      : poll((signal) => operations.getCommand(commandId, { signal }), clientSignal, call);
  }
  return { ...operations, awaitDisposition };
}
