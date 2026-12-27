import Foundation

/// What the factory records about an item. `ItemStatus` says it in the owner's words.
public struct ItemFacts: Hashable, Sendable {
  public enum State: String, Sendable {
    case received, triaging, ready, running, paused, stopping, delivered, closed, failed, cancelled, unknown
    case awaitingType = "awaiting_type"
    case parkedMigration = "parked_migration"
    case parkedRuntime = "parked_runtime"
  }
  public enum Phase: String, Sendable {
    case requested, admitting, provisioning, attached, idle, recovering, completed, stopping, stopped, cancelled, failed
    case superseded, suspended, unknown
    case inTurn = "in_turn"
    case awaitingInput = "awaiting_input"
    case awaitingApproval = "awaiting_approval"
  }
  public struct Task: Hashable, Sendable {
    /// `running`, `done` or `waiting_` with what it waits for.
    public var state: String
    /// Nil while no agent has a run for it.
    public var phase: Open<Phase>?
    public init(state: String, phase: Open<Phase>? = nil) {
      self.state = state
      self.phase = phase
    }
  }
  public enum WaitKind: String, Sendable {
    case checks, resume
    case runSlot = "run_slot"
    case codeHost = "code_host"
  }
  public struct Wait: Hashable, Sendable {
    public var kind: Open<WaitKind>
    /// A code, and after a colon what it is about.
    public var reason: String?
    public init(_ kind: Open<WaitKind>, reason: String? = nil) {
      self.kind = kind
      self.reason = reason
    }
  }

  public var state: Open<State>
  public var lastChange: Date?
  /// The present step, such as `implement`, `validate`, `review` or `ship`.
  public var stage: String?
  /// Nil when they are unknown.
  public var tasks: [Task]?
  public var endReason: String?
  public var waitUntil: Date?
  public var waitsFor: Wait?
  public var pullRequest: PullRequest

  public init(
    state: Open<State>, lastChange: Date? = nil, stage: String? = nil, tasks: [Task]? = nil, endReason: String? = nil,
    waitUntil: Date? = nil, waitsFor: Wait? = nil, pullRequest: PullRequest = .none
  ) {
    self.state = state
    self.lastChange = lastChange
    self.stage = stage
    self.tasks = tasks
    self.endReason = endReason
    self.waitUntil = waitUntil
    self.waitsFor = waitsFor
    self.pullRequest = pullRequest
  }
}

public enum PullRequest: Hashable, Sendable {
  case none
  /// The factory's records can't tell whether one was opened.
  case unknown
  /// `mergedAs` is the commit of the merge, once there is one.
  case known(repository: String, number: Int, url: URL?, mergedAs: String?)

  public var isMerged: Bool {
    if case .known(_, _, _, .some) = self { true } else { false }
  }
}

/// How much an item wants of the owner. Each has a word and a mark, so that nobody has to tell colours apart.
public enum Attention: String, CaseIterable, Sendable {
  case stuck, waiting, working, unknown, delivered, failed, cancelled
  case needsYou = "needs_you"

  public var word: String { Words.attention[rawValue]?.word ?? rawValue }
  public var mark: String { Words.attention[rawValue]?.mark ?? "?" }
}

public enum ItemAction: String, CaseIterable, Sendable {
  /// Lets a stopped run go on.
  case resume
  /// Ends the item.
  case cancel
}

public struct ItemStatus: Hashable, Sendable {
  public let attention: Attention
  /// What happens now, in a sentence.
  public let now: String
  /// What comes next or who has to act. It follows the word "Next:", so it can begin with a small letter.
  public let next: String
  /// When an open approval was asked for, else when the item last went a step on. Nil when that is unknown.
  public let since: Date?
  /// What the owner can do about it, besides deciding an approval.
  public let offers: Set<ItemAction>
  public internal(set) var recoveryCommand: String?
}

/// Which state of an item somebody has seen. A command about the item is only for exactly this one.
public struct ItemVersion: Hashable, Sendable {
  public let revision: String
  /// The runs that were stopped or being stopped. Another run doesn't always give the item another revision.
  public let stoppedRuns: [String]
  public init(revision: String, stoppedRuns: [String]) {
    self.revision = revision
    self.stoppedRuns = stoppedRuns
  }
}

/// An item as the factory gave it, before the approvals are known that it waits for.
public struct ItemRecord: Hashable, Sendable {
  public var id: ItemID
  public var ticket: TicketKey
  /// Nil when the factory has none. It is somebody else's text.
  public var title: String?
  public var startedAt: Date
  public var facts: ItemFacts
  /// Nil when the factory doesn't know the item's state. No command can be sent about it then.
  public var version: ItemVersion?
  public init(
    id: ItemID, ticket: TicketKey, title: String?, startedAt: Date, facts: ItemFacts, version: ItemVersion? = nil
  ) {
    self.id = id
    self.ticket = ticket
    self.title = title
    self.startedAt = startedAt
    self.facts = facts
    self.version = version
  }
}

public struct WorkItem: Identifiable, Hashable, Sendable {
  public let record: ItemRecord
  public let status: ItemStatus
  /// What waits for the owner on this item, the most urgent first.
  public let approvals: [ApprovalSummary]

  public var id: ItemID { record.id }
  public var ticket: TicketKey { record.ticket }
  public var title: String? { record.title }
  public var startedAt: Date { record.startedAt }
  public var pullRequest: PullRequest { record.facts.pullRequest }
}
