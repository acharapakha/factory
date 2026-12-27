import Foundation

/// The newest items of a project and what waits for the owner, sorted. It is made where it is read, never in a view.
public struct Board: Hashable, Sendable {
  public let project: String
  /// When the factory was asked.
  public let asOf: Date
  /// All items, the newest first.
  public let items: [WorkItem]
  /// Whether older items follow, which are not here.
  public let hasOlder: Bool
  /// Whether the inbox was read to its end. Without that nothing may say that nobody is needed.
  public let knowsAllApprovals: Bool

  /// Requests that wait for a decision: what nobody has called harmless comes first, then what waits longest.
  public let approvals: [ApprovalSummary]
  /// Items that need a person for something other than an approval.
  public let needsYou: [WorkItem]
  public let underWay: [WorkItem]
  public let unknown: [WorkItem]
  /// The one that ended last comes first.
  public let ended: [WorkItem]

  /// Only a board that is fresh may say so.
  public var nobodyIsNeeded: Bool {
    knowsAllApprovals && approvals.isEmpty && needsYou.isEmpty && unknown.isEmpty
  }
  /// Requests that stand alone, because their item is not shown here or they have none. The others belong to their item.
  public let loneApprovals: [ApprovalSummary]
  /// How many things need the owner. Every screen shows this number, and the board has a card for each: an item with all
  /// that it asks is one thing.
  public var needsYouCount: Int {
    items.count { !$0.approvals.isEmpty } + loneApprovals.count + needsYou.count + unknown.count
  }
  public func item(_ id: ItemID?) -> WorkItem? { items.first { $0.id == id } }

  /// The items after whose end the factory lets another ticket start. It has at most one of a project open at a time.
  public var openWork: [WorkItem] {
    items.filter { item in
      switch item.record.facts.state {
      case .known(.closed), .known(.failed), .known(.cancelled): false
      default: true
      }
    }
  }
  /// Why work on this ticket can't begin, or nil. It takes both answers as they are: whether a start is offered now is
  /// what `CommandController.startHold` says.
  public func hold(on ticket: TicketQueue.Ticket) -> StartHold? {
    let before = ticket.dependsOn.filter(\.holdsUp).map(\.key)
    let open = openWork
    if ticket.isStarted { return .started }
    if !ticket.isReady || !before.isEmpty { return .waitsFor(before) }
    return open.isEmpty ? nil : .openWork(open)
  }
  public func canStart(_ ticket: TicketQueue.Ticket) -> Bool { hold(on: ticket) == nil }

  /// `approvals` is nil when the inbox could not be read, and `knowsAllApprovals` false when only a part was.
  public init(
    project: String, asOf: Date, records: [ItemRecord], hasOlder: Bool, approvals: [ApprovalSummary]?,
    knowsAllApprovals: Bool
  ) {
    self.project = project
    self.asOf = asOf
    self.hasOlder = hasOlder
    let known = approvals != nil && knowsAllApprovals
    self.knowsAllApprovals = known
    let over = Set(records.filter { Self.isOver($0.facts.state) }.map(\.id))
    // A request of an item that ends or has ended is only not cleared away yet.
    let waiting = (approvals ?? []).filter { $0.item.map { !over.contains($0) } ?? true }.sorted(by: Self.isMoreUrgent)
    self.approvals = waiting
    let shown = Set(records.map(\.id))
    loneApprovals = waiting.filter { $0.item.map { !shown.contains($0) } ?? true }
    let byItem = Dictionary(grouping: waiting, by: \.item)
    let items = records.map { record in
      let own = byItem[record.id] ?? []
      let count = own.isEmpty && !known ? nil : own.count
      var status = ItemStatus(record.facts, openApprovals: count, askedAt: own.map(\.askedAt).min(), at: asOf)
      if record.facts.waitsFor?.kind.word == "workflow_missing", let revision = record.version?.revision {
        let ids = ["project": project, "item": record.id.rawValue, "revision": revision]
        // Each value is going straight into a shell command.
        if ids.values.allSatisfy({ $0.wholeMatch(of: /[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}/) != nil }) {
          status.recoveryCommand = ItemStatus.fill(Words.missingWorkflowCommand, ids)
        }
      }
      return WorkItem(record: record, status: status, approvals: own)
    }
    self.items = items
    // An item whose approval is open stands there and not a second time below.
    let rest = items.filter(\.approvals.isEmpty)
    func with(_ attention: Set<Attention>) -> [WorkItem] { rest.filter { attention.contains($0.status.attention) } }
    needsYou = with([.stuck, .needsYou])
    underWay = with([.working, .waiting])
    unknown = with([.unknown])
    ended = with([.delivered, .failed, .cancelled]).sorted {
      ($0.status.since ?? .distantPast) > ($1.status.since ?? .distantPast)
    }
  }

  private static func isOver(_ state: Open<ItemFacts.State>) -> Bool {
    switch state {
    case .known(.stopping), .known(.delivered), .known(.closed), .known(.failed), .known(.cancelled): true
    default: false
    }
  }
  private static func isMoreUrgent(_ a: ApprovalSummary, _ b: ApprovalSummary) -> Bool {
    let (harmlessA, harmlessB) = (a.critical == .notCritical, b.critical == .notCritical)
    return harmlessA == harmlessB ? a.askedAt < b.askedAt : harmlessB
  }
}

/// Why the start of a ticket is not offered.
public enum StartHold: Hashable, Sendable {
  /// The board or the queue is not read yet, or is old.
  case notCurrent
  /// The tracker gave no answer at the last question, or its last answer is old.
  case trackerSilent(TicketQueue.Failure?)
  /// The newest answer doesn't hold the ticket.
  case notListed
  case started
  /// Empty when the tracker doesn't name what the ticket waits for.
  case waitsFor([TicketKey])
  case openWork([WorkItem])

  static func now(
    _ key: TicketKey, _ board: ScreenState<Board>, _ queue: ScreenState<TicketQueue>, at now: Date
  ) -> StartHold? {
    guard board.isFresh(at: now), queue.isFresh(at: now), let board = board.value, let queue = queue.value else {
      return .notCurrent
    }
    guard queue.failure == nil, let answer = queue.answer, now.timeIntervalSince(answer.at) <= TicketQueue.freshFor
    else { return .trackerSilent(queue.failure) }
    return answer.tickets.first { $0.key == key }.map(board.hold) ?? .notListed
  }
}

extension WorkItem {
  /// The status as a page has to say it. An old answer says nothing about who is needed now, and offers nothing.
  public func status(in board: ScreenState<Board>) -> ItemStatus {
    if board.isFresh { return status }
    let known = ItemStatus(
      record.facts, openApprovals: approvals.isEmpty ? nil : approvals.count, askedAt: approvals.map(\.askedAt).min(),
      at: board.value?.asOf ?? .now)
    return ItemStatus(attention: known.attention, now: known.now, next: known.next, since: known.since, offers: [])
  }
}
