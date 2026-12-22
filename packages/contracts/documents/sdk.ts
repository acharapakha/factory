// Generated from http/operations.yaml. Do not edit.
import type {
  AttachClosePayload,
  AttachInstructionPayload,
  AttachInteractivePayload,
  LeaseAcquireInput,
  LeaseForceReleaseInput,
  LeaseListInput,
  LeaseReleaseInput,
  LeaseRenewInput,
  ResourceRegisterInput,
  ResourceRetireInput,
  SpendRollup,
  WorkContext,
} from "../generated/index.ts";
import {
  validateAttachClosePayload,
  validateAttachInstructionPayload,
  validateAttachInteractivePayload,
  validateAttachViewResponse,
} from "../generated/validators/attach.js";
import { validateVersionsResponse } from "../generated/validators/bootstrap.js";
import { validateCommandReceipt, validateMachineCommandReceipt } from "../generated/validators/commands.js";
import { validateCommandId, validateId } from "../generated/validators/common.js";
import { validateWorkContext } from "../generated/validators/evidence.js";
import {
  validateLeaseAcquireInput,
  validateLeaseForceReleaseInput,
  validateLeaseListInput,
  validateLeasePage,
  validateLeaseQueuePositionInput,
  validateLeaseReleaseInput,
  validateLeaseRenewInput,
  validateQueuePosition,
  validateResourceRegisterInput,
  validateResourceRetireInput,
} from "../generated/validators/tools.js";
import { validateSpendRollup } from "../generated/validators/usage.js";
import type { Command } from "../src/generics.ts";
import { type CallOptions, type ClientOptions, poll, segment, transport } from "../src/http.ts";
import { checkRules } from "../src/rules.ts";

export function createClient(options: ClientOptions) {
  const { projectId, signal: clientSignal } = options;
  const request = transport(options);
  const operations = {
    async getVersions(call?: CallOptions) {
      return request("/versions", "GET", 200, validateVersionsResponse, call);
    },
    async getWorkContext(id: string, depth: WorkContext["depth"], call?: CallOptions) {
      if (!["summary", "decisions", "full"].includes(depth)) throw new TypeError("Invalid request");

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
    async getAttachInstructions(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/attach`,
        "GET",
        200,
        validateAttachViewResponse,
        call,
        (result) => result.runId === id,
        undefined,
        true,
      );
    },
    async requestInteractiveAttach(
      id: string,
      body: Command<AttachInteractivePayload, "urn:factory:attach:AttachInteractivePayload:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:attach:AttachInteractivePayload:1" ||
        !validateAttachInteractivePayload(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/attach/interactive`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "RequestInteractiveAttach",
        body,
      );
    },
    async submitAttachInstruction(
      id: string,
      body: Command<AttachInstructionPayload, "urn:factory:attach:AttachInstructionPayload:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:attach:AttachInstructionPayload:1" ||
        !validateAttachInstructionPayload(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/attach/instructions`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SubmitAttachInstruction" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:evidence:Citation:1"),
        body,
      );
    },
    async closeAttach(
      id: string,
      body: Command<AttachClosePayload, "urn:factory:attach:AttachClosePayload:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:attach:AttachClosePayload:1" ||
        !validateAttachClosePayload(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/attach/close`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "CloseAttach",
        body,
      );
    },
    async registerResource(
      body: Command<ResourceRegisterInput, "urn:factory:tools:ResourceRegisterInput:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:ResourceRegisterInput:1" ||
        !validateResourceRegisterInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.commandId !== body.commandId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/resources`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "RegisterResource" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:tools:ResourceRef:1"),
        body,
      );
    },
    async retireResource(
      resourceId: string,
      body: Command<ResourceRetireInput, "urn:factory:tools:ResourceRetireInput:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:ResourceRetireInput:1" ||
        !validateResourceRetireInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.resourceId !== resourceId ||
        body.payload.commandId !== body.commandId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/resources/${segment(resourceId)}/retire`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "RetireResource" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:tools:ResourceStatus:1"),
        body,
      );
    },
    async acquireLease(body: Command<LeaseAcquireInput, "urn:factory:tools:LeaseAcquireInput:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:LeaseAcquireInput:1" ||
        !validateLeaseAcquireInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/leases`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "AcquireLease" &&
          (result.resultingRef === undefined ||
            result.resultingRef.schemaId === "urn:factory:tools:LeaseDisposition:1"),
        body,
      );
    },
    async listLeases(filters: LeaseListInput = {}, call?: CallOptions) {
      if (!validateLeaseListInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/leases${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateLeasePage,
        call,
      );
    },
    async getLeaseQueuePosition(requestId: string, call?: CallOptions) {
      if (!validateLeaseQueuePositionInput({ requestId })) throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/leases/queue/${segment(requestId)}`,
        "GET",
        200,
        validateQueuePosition,
        call,
        (result) => result.requestId === requestId,
      );
    },
    async renewLease(
      leaseId: string,
      body: Command<LeaseRenewInput, "urn:factory:tools:LeaseRenewInput:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:LeaseRenewInput:1" ||
        !validateLeaseRenewInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.leaseId !== leaseId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/leases/${segment(leaseId)}/renew`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "RenewLease" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:tools:LeaseStatus:1"),
        body,
      );
    },
    async releaseLease(
      leaseId: string,
      body: Command<LeaseReleaseInput, "urn:factory:tools:LeaseReleaseInput:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:LeaseReleaseInput:1" ||
        !validateLeaseReleaseInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.leaseId !== leaseId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/leases/${segment(leaseId)}/release`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ReleaseLease" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:tools:LeaseStatus:1"),
        body,
      );
    },
    async forceReleaseLease(
      leaseId: string,
      body: Command<LeaseForceReleaseInput, "urn:factory:tools:LeaseForceReleaseInput:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:tools:LeaseForceReleaseInput:1" ||
        !validateLeaseForceReleaseInput(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.leaseId !== leaseId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/leases/${segment(leaseId)}/force-release`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ForceReleaseLease" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:tools:LeaseStatus:1"),
        body,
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
