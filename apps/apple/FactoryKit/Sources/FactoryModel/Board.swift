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
  public func item(_ id: ItemID?) -> WorkItem? { items.first { $0.id == id } }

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
    let byItem = Dictionary(grouping: waiting, by: \.item)
    let items = records.map { record in
      let own = byItem[record.id] ?? []
      let count = own.isEmpty && !known ? nil : own.count
      var status = ItemStatus(record.facts, openApprovals: count, askedAt: own.map(\.askedAt).min(), at: asOf)
      if record.facts.waitsFor?.kind.word == "workflow_missing", let revision = record.revision {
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
