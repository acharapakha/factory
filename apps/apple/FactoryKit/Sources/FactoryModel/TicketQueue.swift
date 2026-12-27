import Foundation

/// What the project's tracker has to do, as the factory last read it.
public struct TicketQueue: Hashable, Sendable {
  public struct Ticket: Identifiable, Hashable, Sendable {
    public enum Priority: String, CaseIterable, Sendable { case urgent, high, medium, low, none }
    public struct Dependency: Hashable, Sendable {
      /// A cancelled ticket still holds up the others, so somebody should look.
      public enum State: String, Sendable { case open, closed, cancelled, unknown }
      public let key: TicketKey
      public let state: Open<State>
      public init(key: TicketKey, state: Open<State>) {
        self.key = key
        self.state = state
      }
      public var holdsUp: Bool { state != .known(.closed) }
    }
    public let key: TicketKey
    public let title: String
    /// Nil when it is no secure web address.
    public let url: URL?
    public let isStarted: Bool
    public let priority: Open<Priority>
    public let createdAt: Date
    public let isReady: Bool
    public let dependsOn: [Dependency]
    public var id: TicketKey { key }
    public init(
      key: TicketKey, title: String, url: URL?, isStarted: Bool, priority: Open<Priority>, createdAt: Date,
      isReady: Bool, dependsOn: [Dependency]
    ) {
      self.key = key
      self.title = title
      self.url = url
      self.isStarted = isStarted
      self.priority = priority
      self.createdAt = createdAt
      self.isReady = isReady
      self.dependsOn = dependsOn
    }
  }
  public struct Answer: Hashable, Sendable {
    /// When the tracker said it. This can be long before the factory was asked.
    public let at: Date
    /// By priority and then by age.
    public let tickets: [Ticket]
    /// False when the list is cut.
    public let isComplete: Bool
    /// Tickets in backlog or triage, not marked to do.
    public let backlogCount: Int
    /// False when the backlog count is cut.
    public let isBacklogComplete: Bool
    public init(
      at: Date, tickets: [Ticket], isComplete: Bool, backlogCount: Int = 0, isBacklogComplete: Bool = true
    ) {
      self.at = at
      self.tickets = tickets
      self.isComplete = isComplete
      self.backlogCount = backlogCount
      self.isBacklogComplete = isBacklogComplete
    }
  }
  public struct Failure: Hashable, Sendable {
    public let at: Date
    public let reason: String
    public init(at: Date, reason: String) {
      self.at = at
      self.reason = reason
    }
  }
  /// The factory asks the tracker anew after ten minutes. An answer that is clearly older is of no use for a start. The
  /// board has the same limit.
  static var freshFor: TimeInterval { 12 * 60 }

  /// Which tracker the project uses, or nil when it has none that the factory can read.
  public let source: String?
  /// Nil when the tracker never answered.
  public let answer: Answer?
  /// The last try, when it failed. The answer before it stays.
  public let failure: Failure?
  /// Whether the tracker is being asked right now.
  public let isAsking: Bool
  /// From when on the tracker can be asked again.
  public let canRefreshFrom: Date?
  public init(
    answer: Answer?, failure: Failure?, isAsking: Bool, canRefreshFrom: Date?, source: String? = nil
  ) {
    self.source = source
    self.answer = answer
    self.failure = failure
    self.isAsking = isAsking
    self.canRefreshFrom = canRefreshFrom
  }
}
