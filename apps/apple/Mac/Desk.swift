import FactoryModel
import Observation

/// Where the owner is in the window, and what was opened there.
@Observable
final class Desk {
  enum Page: Hashable { case needsYou, board }
  enum Place: Hashable {
    case approval(ApprovalID)
    case item(ItemID)
  }
  /// A request as it was when the owner opened it.
  final class Decision {
    let summary: ApprovalSummary
    let controller: ApprovalController
    /// The review stands with the item, not with the request.
    let detail: ScreenController<ItemDetail>?
    init(_ summary: ApprovalSummary, _ source: any FactorySource) {
      self.summary = summary
      controller = ApprovalController(summary, source)
      detail = summary.item.map { .detail(of: $0, source) }
    }
    /// An answer has left, and how it ended is not known yet.
    var isUnsettled: Bool {
      switch controller.command.state {
      case .sending, .accepted, .answerUnknown: true
      case .ready, .done, .refused: false
      }
    }
  }

  let source: any FactorySource
  let board: ScreenController<Board>
  let queue: ScreenController<TicketQueue>
  var page = Page.needsYou
  private(set) var place: Place?
  private var decisions: [ApprovalID: Decision] = [:]

  init(_ source: any FactorySource) {
    self.source = source
    board = .board(source)
    queue = .queue(source)
  }

  func decision(_ id: ApprovalID) -> Decision? { decisions[id] }
  /// Requests that left the list while the owner's answer is still unsettled. They must not get lost.
  var unsettled: [Decision] {
    let listed = Set(board.state.value?.approvals.map(\.id) ?? [])
    return decisions.values.filter { $0.isUnsettled && !listed.contains($0.summary.id) }
      .sorted { $0.summary.askedAt < $1.summary.askedAt }
  }

  func open(_ next: Place) {
    if case .approval(let id) = next {
      let known = decisions[id]
      // An unsettled answer stays with its request, so that no second one can be given beside it.
      if let summary = board.state.value?.approvals.first(where: { $0.id == id }), known?.isUnsettled != true,
        known?.summary.digest != summary.digest
      {
        decisions[id] = Decision(summary, source)
      }
      if decisions[id] == nil { return }
    }
    place = next
    page = .needsYou
  }
  func leave() { place = nil }

  /// Opens what the request asks for now, after it has changed.
  func openAnew(_ id: ApprovalID) async {
    await board.refresh()
    open(.approval(id))
  }
  func refresh() {
    Task { await board.refresh() }
    if page == .board { Task { await queue.refresh() } }
  }
}
