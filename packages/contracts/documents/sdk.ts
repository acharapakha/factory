// Generated from http/operations.yaml. Do not edit.
import type {
  AddOwnInput,
  AnswerAsk,
  AnswerSuggestion,
  AskDesk,
  AskTicket,
  AttachClosePayload,
  AttachInstructionPayload,
  AttachInteractivePayload,
  CancelWork,
  ChangeProjectCommand,
  ChooseNewVersionInput,
  ComposeConfiguration,
  ConversationInput,
  CreateProjectRequest,
  DiscardDraft,
  DrainAdmission,
  EnrollmentControl,
  EnrollmentPrepare,
  HandoffSearch,
  HumanReportRequest,
  HumanStepListInput,
  InboxInput,
  InstanceSettingsExplainRequest,
  IssueApprovalChallenge,
  IssueInstanceSettingsChallenge,
  IssueSettingsChallenge,
  LeaseAcquireInput,
  LeaseForceReleaseInput,
  LeaseListInput,
  LeaseReleaseInput,
  LeaseRenewInput,
  OpenRunFolderInput,
  PauseWork,
  ProjectLifecycleCommand,
  ProjectSettingsQuery,
  RemoveHandoff,
  RequestProjectInput,
  ResourceRegisterInput,
  ResourceRetireInput,
  ResumeWork,
  SendBackApproval,
  SetAdmission,
  SpendRollup,
  StepReportPageInput,
  StopWork,
  SubmitApprovalDecision,
  SubmitDirection,
  SubmitIntake,
  SubmitSteer,
  SwitchProjectPlaceInput,
  TakeOverWork,
  TicketQueueInput,
  UndoOwnInput,
  UpdateMachineSettings,
  UpdateProjectSettings,
  UpdateUserSettings,
  VerifySettingsChallenge,
  WithdrawApproval,
  WorkContext,
  WorkListInput,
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
import {
  validateAddOwnInput,
  validateChooseNewVersionInput,
  validateChooseNewVersionResult,
  validateComposeConfiguration,
  validateEnrollmentPrepare,
  validateNewVersion,
  validateOwnChange,
  validateOwnList,
  validateUndoOwnInput,
} from "../generated/validators/configuration.js";
import { validateWorkContext } from "../generated/validators/evidence.js";
import {
  validateAnswerAsk,
  validateApprovalChallenge,
  validateApprovalMark,
  validateApprovalQuestion,
  validateApprovalReturns,
  validateApprovalView,
  validateAskDesk,
  validateAskTicket,
  validateConversationInput,
  validateConversationPage,
  validateDeskEntry,
  validateDeskEvidence,
  validateDeskPage,
  validateDiscardDraft,
  validateHumanReportRequest,
  validateHumanStepDetails,
  validateHumanStepList,
  validateHumanStepListInput,
  validateHumanStepView,
  validateInboxInput,
  validateIssueApprovalChallenge,
  validateSendBackApproval,
  validateStepReportPageInput,
  validateTicketChat,
  validateWithdrawApproval,
  validateWriterConversation,
  validateWriterTalk,
} from "../generated/validators/human-desk.js";
import {
  validateAdmission,
  validateDrainAdmission,
  validateSetAdmission,
  validateSubmitIntake,
  validateTicketQueue,
  validateTicketQueueInput,
  validateTicketText,
} from "../generated/validators/intake.js";
import {
  validateCapabilities,
  validateChangeProjectCommand,
  validateCreateProjectRequest,
  validateInstanceProjects,
  validateProjectCapabilities,
  validateProjectLifecycleCommand,
  validateRequestProjectInput,
  validateRequestProjectResult,
  validateSwitchProjectPlaceInput,
  validateSwitchProjectPlaceResult,
} from "../generated/validators/projects.js";
import { validateSubmitApprovalDecision } from "../generated/validators/security.js";
import {
  validateHandoffList,
  validateHandoffSearch,
  validateOpenRunFolderInput,
  validateOpenRunFolderResult,
  validateRemoveHandoff,
  validateRunActions,
  validateRunActivity,
  validateRunCommand,
  validateRunOutput,
} from "../generated/validators/session.js";
import {
  validateEnrollmentControl,
  validateInstanceSettingsChallenge,
  validateIssueInstanceSettingsChallenge,
  validateIssueSettingsChallenge,
  validateProjectEffectiveSettings,
  validateProjectSettingsQuery,
  validateSettingsChallenge,
  validateVerifySettingsChallenge,
} from "../generated/validators/settings.js";
import {
  validateEffectiveSettings,
  validateInstanceSettingsExplainRequest,
} from "../generated/validators/settings-explain.js";
import {
  validateUpdateMachineSettings,
  validateUpdateProjectSettings,
  validateUpdateUserSettings,
} from "../generated/validators/settings-write.js";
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
import {
  validateItemRunHistory,
  validateItemRunSpend,
  validateProjectSpend,
  validateSpendRollup,
} from "../generated/validators/usage.js";
import {
  validateAnswerSuggestion,
  validateCancelWork,
  validateDeliveryOrder,
  validatePauseWork,
  validateResearchResult,
  validateResumeWork,
  validateStopWork,
  validateSubmitDirection,
  validateSubmitSteer,
  validateSuggestionList,
  validateSuggestionWorkList,
  validateTakeOverWork,
  validateWorkList,
  validateWorkListInput,
  validateWorkListWithTicketUrls,
  validateWorkPath,
  validateWorkProgress,
  validateWorkReason,
  validateWorkResult,
  validateWorkReview,
  validateWorkReviewHistory,
  validateWorkRuns,
  validateWorkStatus,
  validateWorkTiming,
} from "../generated/validators/work.js";
import type { Command, MachineCommand } from "../src/generics.ts";
import {
  type ApprovalDecisionOptions,
  type CallOptions,
  type ClientOptions,
  poll,
  type StepUpOptions,
  segment,
  transport,
} from "../src/http.ts";
import { checkRules } from "../src/rules.ts";

export function createClient(options: ClientOptions) {
  const { projectId, signal: clientSignal } = options;
  const { request, uploadEnrollmentSecret } = transport(options);
  const operations = {
    async getVersions(call?: CallOptions) {
      return request("/versions", "GET", 200, validateVersionsResponse, call, undefined, undefined, {
        operation: "GetVersions",
        schemaId: "urn:factory:bootstrap:VersionsResponse:1",
      });
    },
    async getCapabilities(call?: CallOptions) {
      return request("/v1/capabilities", "GET", 200, validateCapabilities, call, undefined, undefined, {
        operation: "GetCapabilities",
        schemaId: "urn:factory:projects:Capabilities:1",
      });
    },
    async getProjectCapabilities(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/capabilities`,
        "GET",
        200,
        validateProjectCapabilities,
        call,
        undefined,
        undefined,
        { operation: "GetProjectCapabilities", schemaId: "urn:factory:projects:ProjectCapabilities:1" },
      );
    },
    async submitIntake(body: Command<SubmitIntake, "urn:factory:intake:SubmitIntake:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:intake:SubmitIntake:1" ||
        !validateSubmitIntake(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/intakes`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SubmitIntake",
        body,
        { operation: "SubmitIntake", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async getAdmission(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/admission`,
        "GET",
        200,
        validateAdmission,
        call,
        undefined,
        undefined,
        { operation: "GetAdmission", schemaId: "urn:factory:intake:Admission:1" },
      );
    },
    async drainAdmission(body: Command<DrainAdmission, "urn:factory:intake:DrainAdmission:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:intake:DrainAdmission:1" ||
        !validateDrainAdmission(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/admission/drain`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "DrainAdmission" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:intake:Admission:1"),
        body,
        { operation: "DrainAdmission", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async setAdmission(
      body: Omit<Command<SetAdmission, "urn:factory:intake:SetAdmission:1">, "expectedRevision">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some((key) => !["commandId", "schemaId", "supersedesCommandId", "payload"].includes(key)) ||
        body.schemaId !== "urn:factory:intake:SetAdmission:1" ||
        !validateSetAdmission(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/admission/policy`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SetAdmission" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:intake:Admission:1"),
        body,
        { operation: "SetAdmission", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async getTicketQueue(filters: TicketQueueInput = {}, call?: CallOptions) {
      if (!validateTicketQueueInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/tickets${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateTicketQueue,
        call,
        undefined,
        undefined,
        { operation: "GetTicketQueue", schemaId: "urn:factory:intake:TicketQueue:1" },
      );
    },
    async getTicket(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/tickets/${segment(id)}`,
        "GET",
        200,
        validateTicketText,
        call,
        (result) => result.key === id,
        undefined,
        { operation: "GetTicket", schemaId: "urn:factory:intake:TicketText:1", noStore: true },
      );
    },
    async getDeliveryOrder(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/delivery-order`,
        "GET",
        200,
        validateDeliveryOrder,
        call,
        undefined,
        undefined,
        { operation: "GetDeliveryOrder", schemaId: "urn:factory:work:DeliveryOrder:1", noStore: true },
      );
    },
    async listWork(filters: WorkListInput = {}, call?: CallOptions) {
      if (!validateWorkListInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/work${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateWorkList,
        call,
        undefined,
        undefined,
        { operation: "ListWork", schemaId: "urn:factory:work:WorkList:1" },
      );
    },
    async listWorkWithTicketUrls(filters: WorkListInput = {}, call?: CallOptions) {
      if (!validateWorkListInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/work-with-ticket-urls${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateWorkListWithTicketUrls,
        call,
        undefined,
        undefined,
        { operation: "ListWorkWithTicketUrls", schemaId: "urn:factory:work:WorkListWithTicketUrls:1" },
      );
    },
    async getWorkStatus(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}`,
        "GET",
        200,
        validateWorkStatus,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkStatus", schemaId: "urn:factory:work:WorkStatus:1" },
      );
    },
    async getWorkRuns(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/runs`,
        "GET",
        200,
        validateWorkRuns,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkRuns", schemaId: "urn:factory:work:WorkRuns:1", noStore: true },
      );
    },
    async getWorkReason(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/reason`,
        "GET",
        200,
        validateWorkReason,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkReason", schemaId: "urn:factory:work:WorkReason:1" },
      );
    },
    async getWorkProgress(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/progress`,
        "GET",
        200,
        validateWorkProgress,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkProgress", schemaId: "urn:factory:work:WorkProgress:1" },
      );
    },
    async getWorkReview(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/review`,
        "GET",
        200,
        validateWorkReview,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkReview", schemaId: "urn:factory:work:WorkReview:1" },
      );
    },
    async getWorkReviewHistory(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/reviews`,
        "GET",
        200,
        validateWorkReviewHistory,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkReviewHistory", schemaId: "urn:factory:work:WorkReviewHistory:1", noStore: true },
      );
    },
    async listSuggestions(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/suggestions`,
        "GET",
        200,
        validateSuggestionList,
        call,
        undefined,
        undefined,
        { operation: "ListSuggestions", schemaId: "urn:factory:work:SuggestionList:1", noStore: true },
      );
    },
    async listSuggestionWork(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/suggestions/work`,
        "GET",
        200,
        validateSuggestionWorkList,
        call,
        undefined,
        undefined,
        { operation: "ListSuggestionWork", schemaId: "urn:factory:work:SuggestionWorkList:1", noStore: true },
      );
    },
    async answerSuggestion(
      id: string,
      body: Command<AnswerSuggestion, "urn:factory:work:AnswerSuggestion:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:AnswerSuggestion:1" ||
        !validateAnswerSuggestion(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/suggestions`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "AnswerSuggestion",
        body,
        { operation: "AnswerSuggestion", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async listHandoffs(filters: HandoffSearch = {}, call?: CallOptions) {
      if (!validateHandoffSearch(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/handoffs${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateHandoffList,
        call,
        undefined,
        undefined,
        { operation: "ListHandoffs", schemaId: "urn:factory:session:HandoffList:1", noStore: true },
      );
    },
    async removeHandoff(
      id: string,
      body: Command<RemoveHandoff, "urn:factory:session:RemoveHandoff:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:session:RemoveHandoff:1" ||
        !validateRemoveHandoff(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/handoffs/removal`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "RemoveHandoff",
        body,
        { operation: "RemoveHandoff", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async submitDirection(
      id: string,
      body: Command<SubmitDirection, "urn:factory:work:SubmitDirection:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:SubmitDirection:1" ||
        !validateSubmitDirection(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/direction`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SubmitDirection",
        body,
        { operation: "SubmitDirection", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async getResearchResult(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/research`,
        "GET",
        200,
        validateResearchResult,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetResearchResult", schemaId: "urn:factory:work:ResearchResult:1" },
      );
    },
    async getResult(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/result`,
        "GET",
        200,
        validateWorkResult,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetResult", schemaId: "urn:factory:work:WorkResult:1" },
      );
    },
    async getWorkPath(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/path`,
        "GET",
        200,
        validateWorkPath,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkPath", schemaId: "urn:factory:work:WorkPath:1", noStore: true },
      );
    },
    async getWorkTiming(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/timing`,
        "GET",
        200,
        validateWorkTiming,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWorkTiming", schemaId: "urn:factory:work:WorkTiming:1", noStore: true },
      );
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
        undefined,
        { operation: "GetWorkContext", schemaId: "urn:factory:evidence:WorkContext:1" },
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
        undefined,
        { operation: "GetSpend", schemaId: "urn:factory:usage:SpendRollup:1" },
      );
    },
    async getProjectSpend(call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/spend`,
        "GET",
        200,
        validateProjectSpend,
        call,
        undefined,
        undefined,
        { operation: "GetProjectSpend", schemaId: "urn:factory:usage:ProjectSpend:1" },
      );
    },
    async getItemRunSpend(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/run-spend`,
        "GET",
        200,
        validateItemRunSpend,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetItemRunSpend", schemaId: "urn:factory:usage:ItemRunSpend:1" },
      );
    },
    async getItemRunHistory(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/run-history`,
        "GET",
        200,
        validateItemRunHistory,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetItemRunHistory", schemaId: "urn:factory:usage:ItemRunHistory:1" },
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
        undefined,
        undefined,
        { operation: "GetInbox", schemaId: "urn:factory:human-desk:DeskPage:1" },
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
        undefined,
        { operation: "GetInboxEntry", schemaId: "urn:factory:human-desk:DeskEntry:1" },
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
        { operation: "GetEntryEvidence", schemaId: "urn:factory:human-desk:DeskEvidence:1", attachment: true },
      );
    },
    async askTicket(id: string, body: Command<AskTicket, "urn:factory:human-desk:AskTicket:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:AskTicket:1" ||
        !validateAskTicket(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/chat`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "AskTicket",
        body,
        { operation: "AskTicket", schemaId: "urn:factory:commands:CommandReceipt:1", noStore: true },
      );
    },
    async getTicketChat(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/chat`,
        "GET",
        200,
        validateTicketChat,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetTicketChat", schemaId: "urn:factory:human-desk:TicketChat:1", noStore: true },
      );
    },
    async getWriterTalk(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/talk`,
        "GET",
        200,
        validateWriterTalk,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWriterTalk", schemaId: "urn:factory:human-desk:WriterTalk:1" },
      );
    },
    async getWriterConversation(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/work/${segment(id)}/talk/thread`,
        "GET",
        200,
        validateWriterConversation,
        call,
        (result) => result.itemId === id,
        undefined,
        { operation: "GetWriterConversation", schemaId: "urn:factory:human-desk:WriterConversation:1", noStore: true },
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
        undefined,
        { operation: "GetConversation", schemaId: "urn:factory:human-desk:ConversationPage:1" },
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
        { operation: "AskDesk", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "DiscardDraft", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "SubmitSteer", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "PauseWork", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "StopWork", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "ResumeWork", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async takeOverWork(id: string, body: Command<TakeOverWork, "urn:factory:work:TakeOverWork:1">, call?: CallOptions) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:work:TakeOverWork:1" ||
        !validateTakeOverWork(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/items/${segment(id)}/take-over`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "TakeOverWork" &&
          (result.resultingRef === undefined || result.resultingRef.schemaId === "urn:factory:work:WorkStatus:1"),
        body,
        { operation: "TakeOverWork", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "CancelWork", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "AnswerAsk", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        undefined,
        { operation: "GetApproval", schemaId: "urn:factory:human-desk:ApprovalView:1" },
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
        { operation: "IssueApprovalChallenge", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        undefined,
        { operation: "GetApprovalChallenge", schemaId: "urn:factory:human-desk:ApprovalChallenge:1" },
      );
    },
    async getApprovalMark(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/mark`,
        "GET",
        200,
        validateApprovalMark,
        call,
        (result) => result.approvalId === id,
        undefined,
        { operation: "GetApprovalMark", schemaId: "urn:factory:human-desk:ApprovalMark:1" },
      );
    },
    async getApprovalQuestion(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/question`,
        "GET",
        200,
        validateApprovalQuestion,
        call,
        (result) => result.approvalId === id,
        undefined,
        { operation: "GetApprovalQuestion", schemaId: "urn:factory:human-desk:ApprovalQuestion:1" },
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
        {
          operation: "SubmitApprovalDecision",
          schemaId: "urn:factory:commands:CommandReceipt:1",
          stepUp: call?.stepUp,
        },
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
        { operation: "WithdrawApproval", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async getApprovalReturns(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/returns`,
        "GET",
        200,
        validateApprovalReturns,
        call,
        (result) => result.approvalId === id,
        undefined,
        { operation: "GetApprovalReturns", schemaId: "urn:factory:human-desk:ApprovalReturns:1" },
      );
    },
    async sendBackApproval(
      id: string,
      body: Command<SendBackApproval, "urn:factory:human-desk:SendBackApproval:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:human-desk:SendBackApproval:1" ||
        !validateSendBackApproval(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/approvals/${segment(id)}/send-back`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "SendBackApproval",
        body,
        { operation: "SendBackApproval", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        undefined,
        undefined,
        { operation: "ListHumanSteps", schemaId: "urn:factory:human-desk:HumanStepList:1" },
      );
    },
    async getHumanStep(id: string, filters: StepReportPageInput = {}, call?: CallOptions) {
      if (!validateStepReportPageInput(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/human-steps/${segment(id)}${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateHumanStepView,
        call,
        (result) => result.stepId === id,
        undefined,
        { operation: "GetHumanStep", schemaId: "urn:factory:human-desk:HumanStepView:1" },
      );
    },
    async getHumanStepDetails(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/human-steps/${segment(id)}/details`,
        "GET",
        200,
        validateHumanStepDetails,
        call,
        (result) => result.view.stepId === id,
        undefined,
        { operation: "GetHumanStepDetails", schemaId: "urn:factory:human-desk:HumanStepDetails:1" },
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
        { operation: "HumanReport", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async getRunActivity(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/activity`,
        "GET",
        200,
        validateRunActivity,
        call,
        (result) => result.runId === id,
        undefined,
        { operation: "GetRunActivity", schemaId: "urn:factory:session:RunActivity:1", noStore: true },
      );
    },
    async getRunActions(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/actions`,
        "GET",
        200,
        validateRunActions,
        call,
        (result) => result.runId === id,
        undefined,
        { operation: "GetRunActions", schemaId: "urn:factory:session:RunActions:1", noStore: true },
      );
    },
    async getRunOutput(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/output`,
        "GET",
        200,
        validateRunOutput,
        call,
        (result) => result.runId === id,
        undefined,
        { operation: "GetRunOutput", schemaId: "urn:factory:session:RunOutput:1", noStore: true },
      );
    },
    async getRunCommand(id: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/runs/${segment(id)}/command`,
        "GET",
        200,
        validateRunCommand,
        call,
        (result) => result.runId === id,
        undefined,
        { operation: "GetRunCommand", schemaId: "urn:factory:session:RunCommand:1", noStore: true },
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
        { operation: "GetAttachInstructions", schemaId: "urn:factory:attach:AttachViewResponse:1", noStore: true },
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
        { operation: "RequestInteractiveAttach", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "SubmitAttachInstruction", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "CloseAttach", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "RegisterResource", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "RetireResource", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "AcquireLease", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        undefined,
        undefined,
        { operation: "ListLeases", schemaId: "urn:factory:tools:LeasePage:1" },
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
        undefined,
        { operation: "GetLeaseQueuePosition", schemaId: "urn:factory:tools:QueuePosition:1" },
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
        { operation: "RenewLease", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "ReleaseLease", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        { operation: "ForceReleaseLease", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async controlProjectLifecycle(
      body: Command<ProjectLifecycleCommand, "urn:factory:projects:ProjectLifecycleCommand:1"> & {
        expectedRevision: string;
      },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:projects:ProjectLifecycleCommand:1" ||
        !validateProjectLifecycleCommand(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/lifecycle`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ControlProjectLifecycle",
        body,
        { operation: "ControlProjectLifecycle", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async changeProject(
      body: Command<ChangeProjectCommand, "urn:factory:projects:ChangeProjectCommand:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:projects:ChangeProjectCommand:1" ||
        !validateChangeProjectCommand(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/changes`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ChangeProject",
        body,
        { operation: "ChangeProject", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async prepareEnrollment(
      body: Command<EnrollmentPrepare, "urn:factory:configuration:EnrollmentPrepare:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:configuration:EnrollmentPrepare:1" ||
        !validateEnrollmentPrepare(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/enrollments/prepare`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "PrepareEnrollment",
        body,
        { operation: "PrepareEnrollment", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async controlEnrollment(
      enrollmentId: string,
      body: Command<EnrollmentControl, "urn:factory:settings:EnrollmentControl:1"> & { expectedRevision: string },
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:settings:EnrollmentControl:1" ||
        !validateEnrollmentControl(body.payload) ||
        !validateCommandId(body.commandId) ||
        !validateId(body.expectedRevision) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/enrollments/${segment(enrollmentId)}/control`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ControlEnrollment",
        body,
        { operation: "ControlEnrollment", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async composeConfiguration(
      body: Command<ComposeConfiguration, "urn:factory:configuration:ComposeConfiguration:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:configuration:ComposeConfiguration:1" ||
        !validateComposeConfiguration(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/configuration/compose`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "ComposeConfiguration" &&
          (result.resultingRef === undefined ||
            result.resultingRef.schemaId === "urn:factory:configuration:ConfigurationPreview:1"),
        body,
        { operation: "ComposeConfiguration", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    uploadEnrollmentSecret,
    async issueSettingsChallenge(
      body: Command<IssueSettingsChallenge, "urn:factory:settings:IssueSettingsChallenge:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:settings:IssueSettingsChallenge:1" ||
        !validateIssueSettingsChallenge(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/settings/challenges`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "IssueSettingsChallenge" &&
          (result.resultingRef === undefined ||
            result.resultingRef.schemaId === "urn:factory:settings:SettingsChallenge:1"),
        body,
        { operation: "IssueSettingsChallenge", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async verifySettingsChallenge(
      body: Command<VerifySettingsChallenge, "urn:factory:settings:VerifySettingsChallenge:1">,
      call: StepUpOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:settings:VerifySettingsChallenge:1" ||
        !validateVerifySettingsChallenge(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length ||
        call?.stepUp === undefined
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/settings/challenges/verify`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "VerifySettingsChallenge" &&
          (result.resultingRef === undefined ||
            result.resultingRef.schemaId === "urn:factory:settings:SettingsChallenge:1"),
        body,
        {
          operation: "VerifySettingsChallenge",
          schemaId: "urn:factory:commands:CommandReceipt:1",
          stepUp: call?.stepUp,
        },
      );
    },
    async getSettingsChallenge(challengeId: string, call?: CallOptions) {
      return request(
        `/v1/projects/${segment(projectId)}/settings/challenges/${segment(challengeId)}`,
        "GET",
        200,
        validateSettingsChallenge,
        call,
        (result) => result.challengeId === challengeId,
        undefined,
        { operation: "GetSettingsChallenge", schemaId: "urn:factory:settings:SettingsChallenge:1" },
      );
    },
    async getEffectiveSettings(filters: ProjectSettingsQuery = {}, call?: CallOptions) {
      if (!validateProjectSettingsQuery(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/projects/${segment(projectId)}/settings/effective${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateProjectEffectiveSettings,
        call,
        (result) =>
          result.projectId === projectId &&
          (filters.key === undefined ||
            (result.settings.length <= 1 && result.settings.every(({ key }) => key === filters.key))),
        undefined,
        { operation: "GetEffectiveSettings", schemaId: "urn:factory:settings:ProjectEffectiveSettings:1" },
      );
    },
    async updateProjectSettings(
      body: Omit<Command<UpdateProjectSettings, "urn:factory:settings:UpdateProjectSettings:1">, "expectedRevision">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some((key) => !["commandId", "schemaId", "supersedesCommandId", "payload"].includes(key)) ||
        body.schemaId !== "urn:factory:settings:UpdateProjectSettings:1" ||
        !validateUpdateProjectSettings(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/settings`,
        "POST",
        202,
        validateCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "UpdateProjectSettings",
        body,
        { operation: "UpdateProjectSettings", schemaId: "urn:factory:commands:CommandReceipt:1" },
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
        undefined,
        { operation: "GetCommand", schemaId: "urn:factory:commands:CommandReceipt:1" },
      );
    },
    async createProject(
      body: MachineCommand<CreateProjectRequest, "urn:factory:projects:CreateProjectRequest:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:projects:CreateProjectRequest:1" ||
        !validateCreateProjectRequest(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/projects",
        "POST",
        202,
        validateMachineCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "CreateProject",
        body,
        { operation: "CreateProject", schemaId: "urn:factory:commands:MachineCommandReceipt:1" },
      );
    },
    async requestProject(body: RequestProjectInput, call?: CallOptions) {
      if (
        !validateRequestProjectInput(body) ||
        checkRules(body, { schemaId: "urn:factory:projects:RequestProjectInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/project-requests",
        "POST",
        202,
        validateRequestProjectResult,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "RequestProject", schemaId: "urn:factory:projects:RequestProjectResult:1" },
      );
    },
    async switchProjectPlace(body: SwitchProjectPlaceInput, call?: CallOptions) {
      if (
        !validateSwitchProjectPlaceInput(body) ||
        checkRules(body, { schemaId: "urn:factory:projects:SwitchProjectPlaceInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/projects/${segment(projectId)}/place`,
        "POST",
        202,
        validateSwitchProjectPlaceResult,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "SwitchProjectPlace", schemaId: "urn:factory:projects:SwitchProjectPlaceResult:1" },
      );
    },
    async listInstanceProjects(call?: CallOptions) {
      return request("/v1/instance/projects", "GET", 200, validateInstanceProjects, call, undefined, undefined, {
        operation: "ListInstanceProjects",
        schemaId: "urn:factory:projects:InstanceProjects:1",
      });
    },
    async getNewVersion(call?: CallOptions) {
      return request("/v1/instance/new-version", "GET", 200, validateNewVersion, call, undefined, undefined, {
        operation: "GetNewVersion",
        schemaId: "urn:factory:configuration:NewVersion:1",
      });
    },
    async chooseNewVersion(body: ChooseNewVersionInput, call?: CallOptions) {
      if (
        !validateChooseNewVersionInput(body) ||
        checkRules(body, { schemaId: "urn:factory:configuration:ChooseNewVersionInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/new-version",
        "POST",
        202,
        validateChooseNewVersionResult,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "ChooseNewVersion", schemaId: "urn:factory:configuration:ChooseNewVersionResult:1" },
      );
    },
    async listOwn(call?: CallOptions) {
      return request("/v1/instance/own", "GET", 200, validateOwnList, call, undefined, undefined, {
        operation: "ListOwn",
        schemaId: "urn:factory:configuration:OwnList:1",
      });
    },
    async openRunFolder(body: OpenRunFolderInput, call?: CallOptions) {
      if (
        !validateOpenRunFolderInput(body) ||
        checkRules(body, { schemaId: "urn:factory:session:OpenRunFolderInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/open-run-folder",
        "POST",
        202,
        validateOpenRunFolderResult,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "OpenRunFolder", schemaId: "urn:factory:session:OpenRunFolderResult:1" },
      );
    },
    async addOwn(body: AddOwnInput, call?: CallOptions) {
      if (
        !validateAddOwnInput(body) ||
        checkRules(body, { schemaId: "urn:factory:configuration:AddOwnInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/own",
        "POST",
        202,
        validateOwnChange,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "AddOwn", schemaId: "urn:factory:configuration:OwnChange:1" },
      );
    },
    async undoOwn(body: UndoOwnInput, call?: CallOptions) {
      if (
        !validateUndoOwnInput(body) ||
        checkRules(body, { schemaId: "urn:factory:configuration:UndoOwnInput:1" }).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/own/undo",
        "POST",
        202,
        validateOwnChange,
        call,
        (result) => result.requestId === body.requestId,
        body,
        { operation: "UndoOwn", schemaId: "urn:factory:configuration:OwnChange:1" },
      );
    },
    async issueInstanceSettingsChallenge(
      body: MachineCommand<IssueInstanceSettingsChallenge, "urn:factory:settings:IssueInstanceSettingsChallenge:1">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:settings:IssueInstanceSettingsChallenge:1" ||
        !validateIssueInstanceSettingsChallenge(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/settings/challenges",
        "POST",
        202,
        validateMachineCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "IssueInstanceSettingsChallenge",
        body,
        { operation: "IssueInstanceSettingsChallenge", schemaId: "urn:factory:commands:MachineCommandReceipt:1" },
      );
    },
    async verifyInstanceSettingsChallenge(
      body: MachineCommand<VerifySettingsChallenge, "urn:factory:settings:VerifySettingsChallenge:1">,
      call: StepUpOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some(
          (key) => !["commandId", "schemaId", "expectedRevision", "supersedesCommandId", "payload"].includes(key),
        ) ||
        body.schemaId !== "urn:factory:settings:VerifySettingsChallenge:1" ||
        !validateVerifySettingsChallenge(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.expectedRevision !== undefined && !validateId(body.expectedRevision)) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length ||
        call?.stepUp === undefined
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/settings/challenges/verify",
        "POST",
        202,
        validateMachineCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "VerifyInstanceSettingsChallenge",
        body,
        {
          operation: "VerifyInstanceSettingsChallenge",
          schemaId: "urn:factory:commands:MachineCommandReceipt:1",
          stepUp: call?.stepUp,
        },
      );
    },
    async getInstanceSettingsChallenge(challengeId: string, call?: CallOptions) {
      return request(
        `/v1/instance/settings/challenges/${segment(challengeId)}`,
        "GET",
        200,
        validateInstanceSettingsChallenge,
        call,
        (result) => result.challengeId === challengeId,
        undefined,
        { operation: "GetInstanceSettingsChallenge", schemaId: "urn:factory:settings:InstanceSettingsChallenge:1" },
      );
    },
    async getInstanceEffectiveSettings(filters: InstanceSettingsExplainRequest, call?: CallOptions) {
      if (!validateInstanceSettingsExplainRequest(filters)) throw new TypeError("Invalid request");
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined) query.set(name, String(value));
      }
      return request(
        `/v1/instance/settings/effective${query.size ? `?${query.toString()}` : ""}`,
        "GET",
        200,
        validateEffectiveSettings,
        call,
        (result) => result.key === filters.key && result.member === filters.member,
        undefined,
        { operation: "GetInstanceEffectiveSettings", schemaId: "urn:factory:settings:EffectiveSettings:1" },
      );
    },
    async updateUserSettings(
      body: Omit<Command<UpdateUserSettings, "urn:factory:settings:UpdateUserSettings:1">, "expectedRevision">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some((key) => !["commandId", "schemaId", "supersedesCommandId", "payload"].includes(key)) ||
        body.schemaId !== "urn:factory:settings:UpdateUserSettings:1" ||
        !validateUpdateUserSettings(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        "/v1/instance/settings/user",
        "POST",
        202,
        validateMachineCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "UpdateUserSettings",
        body,
        { operation: "UpdateUserSettings", schemaId: "urn:factory:commands:MachineCommandReceipt:1" },
      );
    },
    async updateMachineSettings(
      machineId: string,
      body: Omit<Command<UpdateMachineSettings, "urn:factory:settings:UpdateMachineSettings:1">, "expectedRevision">,
      call?: CallOptions,
    ) {
      if (
        !body ||
        Object.keys(body).some((key) => !["commandId", "schemaId", "supersedesCommandId", "payload"].includes(key)) ||
        body.schemaId !== "urn:factory:settings:UpdateMachineSettings:1" ||
        !validateUpdateMachineSettings(body.payload) ||
        !validateCommandId(body.commandId) ||
        (body.supersedesCommandId !== undefined && !validateCommandId(body.supersedesCommandId)) ||
        checkRules(body).length
      )
        throw new TypeError("Invalid request");

      return request(
        `/v1/instance/machines/${segment(machineId)}/settings`,
        "POST",
        202,
        validateMachineCommandReceipt,
        call,
        (result) =>
          result.commandId === body.commandId &&
          result.originalSchemaId === body.schemaId &&
          result.operationName === "UpdateMachineSettings",
        body,
        { operation: "UpdateMachineSettings", schemaId: "urn:factory:commands:MachineCommandReceipt:1" },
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
        undefined,
        { operation: "GetMachineCommand", schemaId: "urn:factory:commands:MachineCommandReceipt:1" },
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
