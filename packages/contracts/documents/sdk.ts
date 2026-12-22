// Generated from http/operations.yaml. Do not edit.
import type {
  AnswerAsk,
  AskDesk,
  AttachClosePayload,
  AttachInstructionPayload,
  AttachInteractivePayload,
  CancelWork,
  ConversationInput,
  DiscardDraft,
  HumanReportRequest,
  HumanStepListInput,
  InboxInput,
  IssueApprovalChallenge,
  LeaseAcquireInput,
  LeaseForceReleaseInput,
  LeaseListInput,
  LeaseReleaseInput,
  LeaseRenewInput,
  PauseWork,
  ResourceRegisterInput,
  ResourceRetireInput,
  ResumeWork,
  SpendRollup,
  StopWork,
  SubmitApprovalDecision,
  SubmitSteer,
  WithdrawApproval,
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
  validateAnswerAsk,
  validateApprovalChallenge,
  validateApprovalView,
  validateAskDesk,
  validateConversationInput,
  validateConversationPage,
  validateDeskEntry,
  validateDeskEvidence,
  validateDeskPage,
  validateDiscardDraft,
  validateHumanReportRequest,
  validateHumanStepList,
  validateHumanStepListInput,
  validateHumanStepView,
  validateInboxInput,
  validateIssueApprovalChallenge,
  validateWithdrawApproval,
} from "../generated/validators/human-desk.js";
import { validateCapabilities, validateProjectCapabilities } from "../generated/validators/projects.js";
import { validateSubmitApprovalDecision } from "../generated/validators/security.js";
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
import {
  validateCancelWork,
  validatePauseWork,
  validateResumeWork,
  validateStopWork,
  validateSubmitSteer,
} from "../generated/validators/work.js";
import type { Command } from "../src/generics.ts";
import {
  type ApprovalDecisionOptions,
  type CallOptions,
  type ClientOptions,
  poll,
  segment,
  transport,
} from "../src/http.ts";
import { checkRules } from "../src/rules.ts";

export function createClient(options: ClientOptions) {
  const { projectId, signal: clientSignal } = options;
  const request = transport(options);
  const operations = {
    async getVersions(call?: CallOptions) {
      return request("/versions", "GET", 200, validateVersionsResponse, call);
    },
    async getCapabilities(call?: CallOptions) {
      return request("/v1/capabilities", "GET", 200, validateCapabilities, call);
    },
    async getProjectCapabilities(call?: CallOptions) {
      return request(`/v1/projects/${segment(projectId)}/capabilities`, "GET", 200, validateProjectCapabilities, call);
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
    async getInbox(filters: InboxInput = {}, call?: CallOptions) {
      if (!validateInboxInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/inbox${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateDeskPage,
        call,
      );
    },
    async getInboxEntry(entryId: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/inbox/${segment(entryId)}`,
        "GET",
        200,
        validateDeskEntry,
        call,
        (result) => result.entryId === entryId && result.body.value.variant === "inline",
      );
    },
    async getEntryEvidence(entryId: string, id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/inbox/${segment(entryId)}/evidence/${segment(id)}`,
        "GET",
        200,
        validateDeskEvidence,
        call,
        (result) => result.entryId === entryId && result.memberId === id,
        undefined,
        { attachment: true },
      );
    },
    async getConversation(id: string, filters: ConversationInput = {}, call?: CallOptions) {
      if (!validateConversationInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/conversation${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateConversationPage,
        call,
        (result) => result.itemId === id && result.runId === filters.runId,
      );
    },
    async askDesk(id: string, body: Command<AskDesk, "urn:factory:human-desk:AskDesk:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:AskDesk:1" ||
        !validateAskDesk(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/conversation`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "AskDesk",
        body,
      );
    },
    async discardDraft(
      id: string,
      draftId: string,
      body: Command<DiscardDraft, "urn:factory:human-desk:DiscardDraft:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:DiscardDraft:1" ||
        !validateDiscardDraft(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/drafts/${segment(draftId)}/discard`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "DiscardDraft",
        body,
      );
    },
    async submitSteer(
      id: string,
      body: Command<SubmitSteer, "urn:factory:work:SubmitSteer:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:SubmitSteer:1" ||
        !validateSubmitSteer(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/commands/steer`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SubmitSteer",
        body,
      );
    },
    async pauseWork(
      id: string,
      body: Command<PauseWork, "urn:factory:work:PauseWork:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:PauseWork:1" ||
        !validatePauseWork(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/commands/pause`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "PauseWork",
        body,
      );
    },
    async stopWork(id: string, body: Command<StopWork, "urn:factory:work:StopWork:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:StopWork:1" ||
        !validateStopWork(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/commands/stop`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "StopWork",
        body,
      );
    },
    async resumeWork(
      id: string,
      body: Command<ResumeWork, "urn:factory:work:ResumeWork:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:ResumeWork:1" ||
        !validateResumeWork(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/commands/resume`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ResumeWork",
        body,
      );
    },
    async cancelWork(
      id: string,
      body: Command<CancelWork, "urn:factory:work:CancelWork:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:CancelWork:1" ||
        !validateCancelWork(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/commands/cancel`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "CancelWork",
        body,
      );
    },
    async answerAsk(
      id: string,
      body: Command<AnswerAsk, "urn:factory:human-desk:AnswerAsk:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:AnswerAsk:1" ||
        !validateAnswerAsk(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/pipelines/${segment(id)}/answers`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "AnswerAsk",
        body,
      );
    },
    async getApproval(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}`,
        "GET",
        200,
        validateApprovalView,
        call,
        (result) => result.scope.approvalId === id,
      );
    },
    async issueApprovalChallenge(
      id: string,
      body: Command<IssueApprovalChallenge, "urn:factory:human-desk:IssueApprovalChallenge:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:IssueApprovalChallenge:1" ||
        !validateIssueApprovalChallenge(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/challenges`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "IssueApprovalChallenge",
        body,
      );
    },
    async getApprovalChallenge(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/challenge`,
        "GET",
        200,
        validateApprovalChallenge,
        call,
        (result) => result.approvalId === id,
      );
    },
    async submitApprovalDecision(
      id: string,
      body: Command<SubmitApprovalDecision, "urn:factory:security:SubmitApprovalDecision:1">,
      call?: ApprovalDecisionOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:security:SubmitApprovalDecision:1" ||
        !validateSubmitApprovalDecision(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length ||
        (call?.stepUp !== undefined && body.payload.decision !== "approve")
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/responses`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SubmitApprovalDecision",
        body,
        { stepUp: call?.stepUp },
      );
    },
    async withdrawApproval(
      id: string,
      body: Command<WithdrawApproval, "urn:factory:human-desk:WithdrawApproval:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:WithdrawApproval:1" ||
        !validateWithdrawApproval(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/withdraw`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "WithdrawApproval",
        body,
      );
    },
    async listHumanSteps(filters: HumanStepListInput = {}, call?: CallOptions) {
      if (!validateHumanStepListInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/human-steps${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateHumanStepList,
        call,
      );
    },
    async getHumanStep(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/human-steps/${segment(id)}`,
        "GET",
        200,
        validateHumanStepView,
        call,
        (result) => result.stepId === id,
      );
    },
    async humanReport(
      id: string,
      body: Command<HumanReportRequest, "urn:factory:human-desk:HumanReportRequest:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:HumanReportRequest:1" ||
        !validateHumanReportRequest(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        body.payload.commandId !== body.commandId ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/human-steps/${segment(id)}/reports`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "HumanReport",
        body,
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
        { noStore: true },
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
