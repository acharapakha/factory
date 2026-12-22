// Generated from http/operations.yaml. Do not edit.
import type { SpendRollup, WorkContext } from "../generated/index.ts";
import { validateVersionsResponse } from "../generated/validators/bootstrap.js";
import { validateCommandReceipt, validateMachineCommandReceipt } from "../generated/validators/commands.js";
import { validateWorkContext } from "../generated/validators/evidence.js";
import { validateSpendRollup } from "../generated/validators/usage.js";
import { type ClientOptions, poll, segment, transport } from "../src/http.ts";

export function createClient(options: ClientOptions) {
  const { projectId, signal } = options;
  const request = transport(options);
  async function getVersions() {
    const result = await request("/versions", "GET", 200, validateVersionsResponse);

    return result;
  }
  async function getWorkContext(id: string, depth: WorkContext["depth"]) {
    if (!Number.isInteger(depth) || depth < 0 || depth > 16) throw new TypeError("Invalid request");
    const result = await request(
      `/v1/projects/${segment(projectId)}/work/${segment(id)}/context?depth=${depth}`,
      "GET",
      200,
      validateWorkContext,
    );
    if (result.itemRef !== id || result.depth !== depth) throw new Error("Invalid response target");
    return result;
  }
  async function getSpend(id: string, scope: SpendRollup["scope"]) {
    if (!["own", "chain"].includes(scope)) throw new TypeError("Invalid request");
    const result = await request(
      `/v1/projects/${segment(projectId)}/work/${segment(id)}/spend?scope=${scope}`,
      "GET",
      200,
      validateSpendRollup,
    );
    if (result.rootItemId !== id || result.scope !== scope) throw new Error("Invalid response target");
    return result;
  }
  async function getCommand(commandId: string) {
    const result = await request(
      `/v1/projects/${segment(projectId)}/commands/${segment(commandId)}`,
      "GET",
      200,
      validateCommandReceipt,
    );
    if (result.commandId !== commandId) throw new Error("Invalid response target");
    return result;
  }
  async function getMachineCommand(commandId: string) {
    const result = await request(
      `/v1/instance/commands/${segment(commandId)}`,
      "GET",
      200,
      validateMachineCommandReceipt,
    );
    if (result.commandId !== commandId) throw new Error("Invalid response target");
    return result;
  }
  function awaitDisposition(commandId: string) {
    return projectId === undefined
      ? poll(() => getMachineCommand(commandId), signal)
      : poll(() => getCommand(commandId), signal);
  }
  return { getVersions, getWorkContext, getSpend, getCommand, getMachineCommand, awaitDisposition };
}
