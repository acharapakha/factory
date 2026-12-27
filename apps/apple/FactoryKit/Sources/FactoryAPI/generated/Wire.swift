// Written by scripts/apple-generate.ts from the published HTTP contract. Don't edit it.
import FactoryModel
import Foundation

enum Wire {
  struct ApprovalView: Decodable, Sendable {
    let projectId: ProjectId
    let entryId: Id
    let revision: Id
    let scope: ApprovalScope
    let state: Open<State>
    let bundle: ApprovalEvidenceBundle
    let title: String
    let consequences: Consequences
    let assessmentRef: Id?
    let stepUpRequired: Bool
    let actions: [DeskAction]
    let withdrawal: Withdrawal?
    let voidCause: Open<VoidCause>?
    let previousApprovalId: Id?
    let successorApprovalId: Id?
    let labels: Labels
    let provenanceRef: Id
    let disclosureScopeRef: Id
    enum State: String, Sendable {
      case pending
      case approved
      case denied
      case expired
      case voided
      case consumed
    }
    struct Consequences: Decodable, Sendable {
      let approve: String
      let deny: String
      let `return`: String?
    }
    struct Withdrawal: Decodable, Sendable {
      let eligible: Bool
      let reason: String?
      let startedSteps: [Id]
    }
    enum VoidCause: String, Sendable {
      case digestChanged = "digest_changed"
      case policyTightened = "policy_tightened"
      case revoked
      case itemCancelled = "item_cancelled"
      case targetChanged = "target_changed"
    }
  }

  struct ApprovalMark: Decodable, Sendable {
    let projectId: ProjectId
    let approvalId: Id
    let scopeDigest: Digest
    let state: Open<State>
    let mark: CriticalMark?
    enum State: String, Sendable {
      case critical
      case notCritical = "not_critical"
      case unknown
    }
  }

  struct DeskEvidence: Decodable, Sendable {
    let projectId: ProjectId
    let entryId: Id
    let memberId: Id
    let mediaType: String
    let byteCount: Int
    let digest: Digest
    let bytes: String
    let labels: Labels
    let provenanceRef: Id
    let disclosureScopeRef: Id
  }

  struct DeskPage: Decodable, Sendable {
    let snapshot: StreamSnapshot
    let entries: [DeskEntry]
    let next: String?
  }

  struct SpendRollup: Decodable, Sendable {
    let projectId: ProjectId
    let rootItemId: ItemId
    let asOfCursor: Id
    let scope: Open<Scope>
    let includedItemIds: [ItemId]
    let byItem: [ByItem]
    let totalsByCurrency: [SpendTotal]
    let quantitiesByUnit: [UsageQuantity]
    let estimatedComponents: [EstimatedComponent]
    let unavailableComponents: [UnavailableComponent]
    let completeness: Open<Completeness>
    let gaps: [Open<Gap>]
    let evidenceRefs: [Id]
    enum Scope: String, Sendable {
      case own
      case chain
    }
    struct ByItem: Decodable, Sendable {
      let itemId: ItemId
      let totalsByCurrency: [SpendTotal]
      let quantitiesByUnit: [UsageQuantity]
    }
    struct EstimatedComponent: Decodable, Sendable {
      let itemId: ItemId
      let usageId: Id
    }
    struct UnavailableComponent: Decodable, Sendable {
      let itemId: ItemId
      let usageId: Id
    }
    enum Completeness: String, Sendable {
      case complete
      case incomplete
    }
    enum Gap: String, Sendable {
      case unavailableCost = "unavailable_cost"
      case hiddenMembers = "hidden_members"
      case corruptCycle = "corrupt_cycle"
    }
  }

  struct TicketQueue: Decodable, Sendable {
    let projectId: ProjectId
    let source: Id?
    let asking: Bool
    let refreshFrom: Instant?
    let answer: Answer?
    let failure: Failure?
    struct Answer: Decodable, Sendable {
      let at: Instant
      let list: TicketList
    }
    struct Failure: Decodable, Sendable {
      let at: Instant
      let reason: Id
    }
  }

  struct WorkReview: Decodable, Sendable {
    let projectId: ProjectId
    let itemId: ItemId
    let review: Review
    enum Review: Decodable, Sendable {
      case none
      case running(Running)
      case unanswered(Unanswered)
      case answered(Answered)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "none": self = .none
        case "running": self = .running(try Running(from: decoder))
        case "unanswered": self = .unanswered(try Unanswered(from: decoder))
        case "answered": self = .answered(try Answered(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Running: Decodable, Sendable {
        let runId: RunId
        let headRevision: Id
      }
      struct Unanswered: Decodable, Sendable {
        let runId: RunId
        let headRevision: Id
      }
      struct Answered: Decodable, Sendable {
        let runId: RunId
        let headRevision: Id
        let diffDigest: Digest
        let answer: Open<Answer>
        let summary: String
        let reasons: [Reason]
        let lookedAt: [String]
        enum Answer: String, Sendable {
          case approve
          case askOwner = "ask_owner"
        }
        struct Reason: Decodable, Sendable {
          let code: Id
          let text: String
          let paths: [String]
        }
      }
    }
  }

  struct WorkList: Decodable, Sendable {
    let projectId: ProjectId
    let items: [Item]
    let next: String?
    struct Item: Decodable, Sendable {
      let ticket: Ticket
      let startedAt: Instant
      let status: WorkStatus
      let reason: WorkReason
      let progress: WorkProgress
      struct Ticket: Decodable, Sendable {
        let key: Id
        let title: String?
        let labels: Labels
      }
    }
  }

  typealias ProjectId = String

  typealias Id = String

  struct ApprovalScope: Decodable, Sendable {
    let approvalId: Id
    let kind: Open<Kind>
    let actionKind: Open<ActionKind>?
    let actorRef: ActorRef
    let approverEligibilityRef: Id
    let policyRevision: Id
    let expiresAt: Instant?
    let riskTier: Open<RiskTier>
    let evidenceRefs: [Id]
    let evidenceDigest: Digest
    let steps: [ApprovalStepScope]
    let scopeDigest: Digest
    enum Kind: String, Sendable {
      case action
      case gate
    }
    enum ActionKind: String, Sendable {
      case ordinary
      case release
    }
    enum RiskTier: String, Sendable {
      case t0 = "T0"
      case t1 = "T1"
      case t2 = "T2"
      case t3 = "T3"
    }
  }

  struct ApprovalEvidenceBundle: Decodable, Sendable {
    let operationKey: Id
    let items: [Item]
    let labels: Labels
    struct Item: Decodable, Sendable {
      let variant: Open<Variant>
      let ref: Ref
      let digest: Digest
      enum Variant: String, Sendable {
        case diff
        case migration
        case checkResult = "check_result"
        case provenance
        case labels
        case releaseReceipt = "release_receipt"
        case other
      }
    }
  }

  struct DeskAction: Decodable, Sendable {
    let operationId: Open<OperationId>
    let targetId: Id
    let expectedRevision: Id?
    let expectedDigest: Digest?
    let stepUpRequired: Bool
    enum OperationId: String, Sendable {
      case askDesk = "AskDesk"
      case answerAsk = "AnswerAsk"
      case discardDraft = "DiscardDraft"
      case submitSteer = "SubmitSteer"
      case pauseWork = "PauseWork"
      case stopWork = "StopWork"
      case resumeWork = "ResumeWork"
      case cancelWork = "CancelWork"
      case issueApprovalChallenge = "IssueApprovalChallenge"
      case submitApprovalDecision = "SubmitApprovalDecision"
      case withdrawApproval = "WithdrawApproval"
      case humanReport = "HumanReport"
    }
  }

  struct Labels: Decodable, Sendable {
    let untrusted: Bool
    let sensitive: Bool
    let uSources: [Id]
    let sSources: [Id]
  }

  typealias Digest = String

  struct CriticalMark: Decodable, Sendable {
    let hits: [Hit]
    struct Hit: Decodable, Sendable {
      let rule: String
      let reason: String
      let subjects: [String]
      let subjectCount: Int
    }
  }

  struct StreamSnapshot: Decodable, Sendable {
    let projectId: ProjectId
    let eventMajor: Int
    let cursor: StreamCursor
    let takenAt: Instant
    let projection: Ref
  }

  struct DeskEntry: Decodable, Sendable {
    let projectId: ProjectId
    let entryId: Id
    let revision: Id
    let createdAt: Instant
    let updatedAt: Instant
    let actor: ActorRef
    let thread: DeskThread?
    let correlationId: Id
    let replyTo: Id?
    let body: ContentOfDeskBody
    let links: [DeskLink]
    let actions: [DeskAction]
    let delivery: [DeliveryView]
  }

  typealias ItemId = String

  struct SpendTotal: Decodable, Sendable {
    let total: Money
    let measurementQuality: MeasurementQuality
  }

  struct UsageQuantity: Decodable, Sendable {
    let unit: String
    let quantity: Int
    let measurementQuality: MeasurementQuality
  }

  typealias Instant = Date

  struct TicketList: Decodable, Sendable {
    let tickets: [Ticket]
    let complete: Bool
    let backlog: Backlog
    struct Ticket: Decodable, Sendable {
      let key: Id
      let title: String
      let url: String
      let state: Open<State>
      let priority: Open<Priority>
      let createdAt: Instant
      let ready: Bool
      let dependsOn: [DependsOn]
      enum State: String, Sendable {
        case unstarted
        case started
      }
      enum Priority: String, Sendable {
        case urgent
        case high
        case medium
        case low
        case none
      }
      struct DependsOn: Decodable, Sendable {
        let key: Id
        let state: Open<State>
        enum State: String, Sendable {
          case open
          case closed
          case cancelled
          case unknown
        }
      }
    }
    struct Backlog: Decodable, Sendable {
      let count: Int
      let complete: Bool
    }
  }

  typealias RunId = String

  struct WorkStatus: Decodable, Sendable {
    let projectId: ProjectId
    let itemId: ItemId
    let revision: Id?
    let status: ItemStatus
    let pauseReason: Open<PauseReason>?
    let workTypeId: Id?
    let lastTransitionAt: Instant?
    let stage: Stage?
    let tasks: Tasks
    let openSteers: OpenSteers
    let spend: Spend
    enum PauseReason: String, Sendable {
      case human
      case checkinStop = "checkin_stop"
    }
    struct Stage: Decodable, Sendable {
      let stageId: Id
      let traversalSeq: Int
      let state: StageStatus
      let outcome: Open<Outcome>?
      let failureReason: Open<FailureReason>?
      enum Outcome: String, Sendable {
        case passed
        case failed
      }
      enum FailureReason: String, Sendable {
        case taskFailedAfterRetries = "task_failed_after_retries"
        case overMaxTasks = "over_max_tasks"
        case cyclic
      }
    }
    enum Tasks: Decodable, Sendable {
      case unknown
      case known(Known)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "unknown": self = .unknown
        case "known": self = .known(try Known(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Known: Decodable, Sendable {
        let items: [Item]
        let omitted: Int
        struct Item: Decodable, Sendable {
          let assignmentId: AssignmentId
          let state: TaskStatus
          let failureReason: Open<FailureReason>?
          let run: Run?
          enum FailureReason: String, Sendable {
            case failedAfterRetries = "failed_after_retries"
            case linkedUnresolved = "linked_unresolved"
          }
          struct Run: Decodable, Sendable {
            let runId: RunId
            let phase: RunPhase
            let failureReason: Open<FailureReason>?
            let interruptKind: Open<InterruptKind>?
            enum FailureReason: String, Sendable {
              case authIsolationUnsupported = "auth_isolation_unsupported"
              case provisionFailed = "provision_failed"
              case recoveryExhausted = "recovery_exhausted"
            }
            enum InterruptKind: String, Sendable {
              case stop
              case cancel
              case fence
            }
          }
        }
      }
    }
    enum OpenSteers: Decodable, Sendable {
      case unknown
      case known(Known)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "unknown": self = .unknown
        case "known": self = .known(try Known(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Known: Decodable, Sendable {
        let reviewedThrough: Int
        let items: [Item]
        let omitted: Int
        struct Item: Decodable, Sendable {
          let messageId: Id
          let createdAt: Instant
          let sequence: Int
        }
      }
    }
    enum Spend: Decodable, Sendable {
      case unknown
      case known(Known)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "unknown": self = .unknown
        case "known": self = .known(try Known(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Known: Decodable, Sendable {
        let totalsByCurrency: [SpendTotal]
      }
    }
  }

  struct WorkReason: Decodable, Sendable {
    let projectId: ProjectId
    let itemId: ItemId
    let endReason: Id?
    let ciWaitUntil: Instant?
  }

  struct WorkProgress: Decodable, Sendable {
    let projectId: ProjectId
    let itemId: ItemId
    let pullRequest: PullRequest
    let waitsFor: WaitsFor?
    enum PullRequest: Decodable, Sendable {
      case none
      case unknown
      case known(Known)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "none": self = .none
        case "unknown": self = .unknown
        case "known": self = .known(try Known(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Known: Decodable, Sendable {
        let repository: String
        let number: Int
        let url: String?
        let mergeRevision: Id?
      }
    }
    struct WaitsFor: Decodable, Sendable {
      let kind: Open<Kind>
      let reason: Id?
      enum Kind: String, Sendable {
        case runSlot = "run_slot"
        case checks
        case codeHost = "code_host"
      }
    }
  }

  struct ActorRef: Decodable, Sendable {
    let instanceId: Id
    let actorId: Id
    let kind: Open<Kind>
    let onBehalfOf: Id?
    let via: Id?
    enum Kind: String, Sendable {
      case human
      case client
      case run
      case connector
      case service
      case instance
    }
  }

  struct ApprovalStepScope: Decodable, Sendable {
    let operationKey: Id
    let stepId: Id
    let action: Id
    let targetRef: StepTarget
    let audience: Digest
    let finalRepresentationDigest: Digest
    let artifactRevision: String?
    let evidenceDigest: Digest
    let conditions: [DeterministicCondition]
    let maximumInvocations: Int
    let stepScopeDigest: Digest
  }

  struct Ref: Decodable, Sendable {
    let projectId: ProjectId
    let kind: String
    let id: Id
    let revision: Id?
    let digest: Digest?
    let schemaId: String
    let labels: Labels
    let provenanceRef: Id
    let released: Id?
  }

  typealias StreamCursor = String

  struct DeskThread: Decodable, Sendable {
    let itemId: ItemId
    let runId: RunId?
  }

  struct ContentOfDeskBody: Decodable, Sendable {
    let schemaId: String
    let value: Value
    let labels: Labels
    let provenanceRef: Id
    let disclosureScopeRef: Id
    let released: Id?
    enum Value: Decodable, Sendable {
      case inline(Inline)
      case ref(Ref)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "inline": self = .inline(try Inline(from: decoder))
        case "ref": self = .ref(try Ref(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Inline: Decodable, Sendable {
        let data: DeskBody
      }
      struct Ref: Decodable, Sendable {
        let ref: RefValue
        struct RefValue: Decodable, Sendable {
          let projectId: ProjectId
          let kind: String
          let id: Id
          let revision: Id?
          let digest: Digest?
          let schemaId: String
          let labels: Labels
          let provenanceRef: Id
          let released: Id?
        }
      }
    }
  }

  struct DeskLink: Decodable, Sendable {
    let operationId: Open<OperationId>
    let targetId: Id
    let itemId: ItemId?
    let runId: RunId?
    enum OperationId: String, Sendable {
      case getInbox = "GetInbox"
      case getInboxEntry = "GetInboxEntry"
      case getEntryEvidence = "GetEntryEvidence"
      case getConversation = "GetConversation"
      case getApproval = "GetApproval"
      case getApprovalChallenge = "GetApprovalChallenge"
      case listHumanSteps = "ListHumanSteps"
      case getHumanStep = "GetHumanStep"
    }
  }

  struct DeliveryView: Decodable, Sendable {
    let bindingId: Id?
    let state: Open<State>
    let reasonCode: Id?
    enum State: String, Sendable {
      case pending
      case available
      case blocked
      case uncertain
    }
  }

  struct Money: Decodable, Sendable {
    let amount: String
    let currency: String
  }

  enum MeasurementQualityValue: String, Sendable {
    case measured
    case reported
    case estimated
  }
  typealias MeasurementQuality = Open<MeasurementQualityValue>

  enum ItemStatusValue: String, Sendable {
    case received
    case triaging
    case ready
    case awaitingType = "awaiting_type"
    case running
    case paused
    case parkedMigration = "parked_migration"
    case parkedRuntime = "parked_runtime"
    case delivered
    case failed
    case closed
    case cancelled
    case unknown
  }
  typealias ItemStatus = Open<ItemStatusValue>

  enum StageStatusValue: String, Sendable {
    case pending
    case resolvingRuntime = "resolving_runtime"
    case planning
    case running
    case blockedRuntime = "blocked_runtime"
    case gating
    case exited
    case unknown
  }
  typealias StageStatus = Open<StageStatusValue>

  typealias AssignmentId = String

  enum TaskStatusValue: String, Sendable {
    case pending
    case ready
    case running
    case waitingCapacity = "waiting_capacity"
    case waitingLease = "waiting_lease"
    case waitingAnswer = "waiting_answer"
    case waitingApproval = "waiting_approval"
    case waitingHumanStep = "waiting_human_step"
    case waitingLinkedItem = "waiting_linked_item"
    case waitingQuota = "waiting_quota"
    case waitingCredential = "waiting_credential"
    case done
    case failed
    case cancelled
    case unknown
  }
  typealias TaskStatus = Open<TaskStatusValue>

  enum RunPhaseValue: String, Sendable {
    case requested
    case provisioning
    case suspended
    case idle
    case failed
    case inTurn = "in_turn"
    case awaitingApproval = "awaiting_approval"
    case awaitingInput = "awaiting_input"
    case recovering
    case stopping
    case stopped
    case cancelled
    case superseded
    case attached
    case completed
    case admitting
    case unknown
  }
  typealias RunPhase = Open<RunPhaseValue>

  struct StepTarget: Decodable, Sendable {
    let system: Id
    let object: String
    let revision: String?
  }

  struct DeterministicCondition: Decodable, Sendable {
    let variant: Id
    let parameters: [String: String]?
  }

  enum DeskBody: Decodable, Sendable {
    case notice(Notice)
    case question(Question)
    case prompt(Prompt)
    case response(Response)
    case answer(Answer)
    case draft(Draft)
    case steer(Steer)
    case approval(Approval)
    case humanStep(HumanStep)
    case report(Report)
    case other(String)
    init(from decoder: any Decoder) throws {
      switch try decoder.variant("variant") {
      case "notice": self = .notice(try Notice(from: decoder))
      case "question": self = .question(try Question(from: decoder))
      case "prompt": self = .prompt(try Prompt(from: decoder))
      case "response": self = .response(try Response(from: decoder))
      case "answer": self = .answer(try Answer(from: decoder))
      case "draft": self = .draft(try Draft(from: decoder))
      case "steer": self = .steer(try Steer(from: decoder))
      case "approval": self = .approval(try Approval(from: decoder))
      case "human_step": self = .humanStep(try HumanStep(from: decoder))
      case "report": self = .report(try Report(from: decoder))
      case let value: self = .other(value)
      }
    }
    struct Notice: Decodable, Sendable {
      let level: Open<Level>
      let title: String
      let text: String
      let causeRef: Id
      let nextCheckAt: Instant?
      enum Level: String, Sendable {
        case badge
        case notify
      }
    }
    struct Question: Decodable, Sendable {
      let askId: Id
      let pipelineId: Id
      let messageId: Id
      let text: String
      let options: [DeskOption]
      let allowText: Bool
      let blocks: Bool?
      let searchedRefs: [Id]
      let proposedDefault: String?
      let rationale: String?
    }
    struct Prompt: Decodable, Sendable {
      let text: String
      let citationRef: Id
    }
    struct Response: Decodable, Sendable {
      let asOf: Instant
      let asOfRevision: Id
      let claims: [DeskClaim]
      let pendingRunIds: [RunId]
      let checkState: Open<CheckState>
      enum CheckState: String, Sendable {
        case storedOnly = "stored_only"
        case waiting
        case current
        case partial
        case unavailable
      }
    }
    struct Answer: Decodable, Sendable {
      let askId: Id
      let messageId: Id
      let text: String
      let citationRef: Id
    }
    struct Draft: Decodable, Sendable {
      let draftId: Id
      let state: Open<State>
      let citationRef: Id
      let interpretation: String
      let baseRevision: Id
      let reviewedThrough: Int
      let conflicts: [Id]
      let target: DeskTarget
      enum State: String, Sendable {
        case drafted
        case confirmed
        case abandoned
        case posted
        case heldStale = "held_stale"
      }
    }
    struct Steer: Decodable, Sendable {
      let messageId: Id
      let text: String
      let confirmedAt: Instant
      let sequence: Int
      let deliveryStates: [DeliveryState]
      let compliance: Open<Compliance>
      let evidenceRefs: [Id]
      let supersedes: Id?
      enum Compliance: String, Sendable {
        case open
        case satisfied
        case disputed
        case superseded
      }
    }
    struct Approval: Decodable, Sendable {
      let view: ApprovalView
    }
    struct HumanStep: Decodable, Sendable {
      let stepId: Id
      let noticeSeq: Int
      let state: Open<State>
      let instructions: Instructions
      let plain: String
      let diagnosis: ObservationDiagnosis?
      enum State: String, Sendable {
        case preparing
        case withHuman = "with_human"
        case reported
        case verifying
        case done
        case cancelled
      }
    }
    struct Report: Decodable, Sendable {
      let stepId: Id
      let reportId: Id
      let outcome: Open<Outcome>
      let disposition: Open<Disposition>
      let reportRef: StepReportRef
      enum Outcome: String, Sendable {
        case done
        case failed
        case unsure
      }
      enum Disposition: String, Sendable {
        case accepted
        case lateReport = "late_report"
        case reportWhileChecking = "report_while_checking"
      }
    }
  }

  struct DeskOption: Decodable, Sendable {
    let optionId: String
    let label: String
    let effect: String?
    let recommended: Bool
  }

  struct DeskClaim: Decodable, Sendable {
    let text: String
    let status: Open<Status>
    let sourceRefs: [Id]
    let verifyBy: String?
    enum Status: String, Sendable {
      case verified
      case userConfirmed = "user_confirmed"
      case reported
      case unverified
    }
  }

  enum DeskTarget: Decodable, Sendable {
    case item
    case run(Run)
    case other(String)
    init(from decoder: any Decoder) throws {
      switch try decoder.variant("variant") {
      case "item": self = .item
      case "run": self = .run(try Run(from: decoder))
      case let value: self = .other(value)
      }
    }
    struct Run: Decodable, Sendable {
      let runId: RunId
    }
  }

  enum DeliveryStateValue: String, Sendable {
    case posted
    case pending
    case presented
    case refused
    case acknowledged
    case redirected
    case held
    case bounced
    case timedOut = "timed_out"
  }
  typealias DeliveryState = Open<DeliveryStateValue>

  struct Instructions: Decodable, Sendable {
    let preamble: String?
    let goal: String
    let whyHuman: String
    let removal: String
    let environment: Environment
    let actions: [Action]
    let success: [String]
    let failureModes: [FailureMode]
    let reportBack: String
    let missing: [ObservationDiagnosis]
    let agentReason: String
    let agentNotes: String?
    struct Environment: Decodable, Sendable {
      let kind: Open<Kind>
      let workingDirectory: String?
      enum Kind: String, Sendable {
        case hostTerminal = "host_terminal"
        case browser
        case both
      }
    }
    enum Action: Decodable, Sendable {
      case command(Command)
      case visit(Visit)
      case other(String)
      init(from decoder: any Decoder) throws {
        switch try decoder.variant("variant") {
        case "command": self = .command(try Command(from: decoder))
        case "visit": self = .visit(try Visit(from: decoder))
        case let value: self = .other(value)
        }
      }
      struct Command: Decodable, Sendable {
        let text: String
      }
      struct Visit: Decodable, Sendable {
        let url: String
        let what: String
      }
    }
    struct FailureMode: Decodable, Sendable {
      let symptom: String
      let meaning: String
      let next: String
    }
  }

  struct ObservationDiagnosis: Decodable, Sendable {
    let code: Open<Code>
    let target: String?
    enum Code: String, Sendable {
      case missingBinding = "missing_binding"
      case bindingUnverified = "binding_unverified"
      case bindingFailing = "binding_failing"
      case credentialNotUpdated = "credential_not_updated"
      case previousValueStillValid = "previous_value_still_valid"
      case invalidPrivateKey = "invalid_private_key"
      case appCredentialsInvalid = "app_credentials_invalid"
      case installationNotFound = "installation_not_found"
      case installationSuspended = "installation_suspended"
      case missingPermission = "missing_permission"
      case excessivePermission = "excessive_permission"
      case repositoryNotAccessible = "repository_not_accessible"
      case pocProtectionNotEnforced = "poc_protection_not_enforced"
      case oauthTokenRejected = "oauth_token_rejected"
      case organizationMismatch = "organization_mismatch"
      case teamNotAccessible = "team_not_accessible"
      case healthCheckFailed = "health_check_failed"
    }
  }

  struct StepReportRef: Decodable, Sendable {
    let kind: String
    let stepId: Id
    let reportId: Id
  }
}

extension Wire {
  static func getApproval(projectId: String, id: String) -> Read<ApprovalView> {
    Read(path: "/v1/projects/\(segment(projectId))/approvals/\(segment(id))", query: [])
  }
  static func getApprovalMark(projectId: String, id: String) -> Read<ApprovalMark> {
    Read(path: "/v1/projects/\(segment(projectId))/approvals/\(segment(id))/mark", query: [])
  }
  static func getEntryEvidence(projectId: String, entryId: String, id: String) -> Read<DeskEvidence> {
    Read(path: "/v1/projects/\(segment(projectId))/inbox/\(segment(entryId))/evidence/\(segment(id))", query: [])
  }
  static func getInbox(projectId: String, state: String? = nil, limit: String? = nil, cursor: String? = nil, snapshotId: String? = nil) -> Read<DeskPage> {
    Read(path: "/v1/projects/\(segment(projectId))/inbox", query: [("state", state), ("limit", limit), ("cursor", cursor), ("snapshotId", snapshotId)])
  }
  static func getSpend(projectId: String, id: String, scope: String) -> Read<SpendRollup> {
    Read(path: "/v1/projects/\(segment(projectId))/work/\(segment(id))/spend", query: [("scope", scope)])
  }
  static func getTicketQueue(projectId: String, refresh: String? = nil) -> Read<TicketQueue> {
    Read(path: "/v1/projects/\(segment(projectId))/tickets", query: [("refresh", refresh)])
  }
  static func getWorkReview(projectId: String, id: String) -> Read<WorkReview> {
    Read(path: "/v1/projects/\(segment(projectId))/work/\(segment(id))/review", query: [])
  }
  static func listWork(projectId: String, limit: String? = nil, cursor: String? = nil) -> Read<WorkList> {
    Read(path: "/v1/projects/\(segment(projectId))/work", query: [("limit", limit), ("cursor", cursor)])
  }
}
