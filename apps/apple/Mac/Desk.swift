import FactoryModel
import Observation

/// Where the owner is in the window, what was opened there, and what was sent from it.
@Observable
final class Desk {
  enum Page: Hashable { case needsYou, board }
  /// What can be opened is what a command can be about.
  typealias Place = FactoryCommand.Subject

  /// A request as it was when the owner opened it.
  final class Decision {
    let summary: ApprovalSummary
    let controller: ApprovalController
    /// The review stands with the item, not with the request.
    let detail: ScreenController<ItemDetail>?
    init(_ summary: ApprovalSummary, board: ScreenController<Board>, _ source: any FactorySource) {
      self.summary = summary
      controller = ApprovalController(summary, board: board, source)
      detail = summary.item.map { .detail(of: $0, source) }
    }
    var isWithdrawable: Bool { controller.card.state.value?.isWithdrawable ?? false }
  }
  /// Something that the owner sent and whose end is not known, or not read yet.
  struct Sent: Identifiable {
    let place: Place
    let title: String
    let answer: Answer
    var id: Place { place }
  }

  let source: any FactorySource
  let board: ScreenController<Board>
  let queue: ScreenController<TicketQueue>
  var page = Page.needsYou
  private(set) var place: Place?
  private var decisions: [ApprovalID: Decision] = [:]
  /// Of items and tickets. Each stays, so that no second command can be given beside an unsettled one.
  private var commands: [Place: CommandController] = [:]
  /// As they were when they were opened. A ticket leaves the queue when its work begins.
  private var tickets: [TicketKey: TicketQueue.Ticket] = [:]

  init(_ source: any FactorySource) {
    self.source = source
    board = .board(source)
    queue = .queue(source)
  }

  func decision(_ id: ApprovalID) -> Decision? { decisions[id] }
  func ticket(_ key: TicketKey) -> TicketQueue.Ticket? { listed(key) ?? tickets[key] }
  func listed(_ key: TicketKey) -> TicketQueue.Ticket? {
    queue.state.value?.answer?.tickets.first { $0.key == key }
  }
  func command(_ place: Place) -> CommandController? {
    if case .approval(let id) = place { decisions[id]?.controller.command } else { commands[place] }
  }

  // MARK: Going from one to another

  func open(_ next: Place) {
    switch next {
    case .approval(let id):
      let known = decisions[id]
      let isUnsettled = known?.controller.command.state.isUnsettled ?? false
      // An unsettled answer stays with its request, so that no second one can be given beside it.
      if let summary = board.state.value?.approvals.first(where: { $0.id == id }), !isUnsettled,
        known?.summary.digest != summary.digest
      {
        decisions[id] = Decision(summary, board: board, source)
      }
      if decisions[id] == nil { return }
    case .ticket(let key):
      guard let ticket = ticket(key) else { return }
      tickets[key] = ticket
      fallthrough
    case .item:
      if commands[next] == nil { commands[next] = CommandController(source, about: next) }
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
    if page == .needsYou, let place { Task { await command(place)?.ask() } }
  }

  // MARK: Commands

  /// What the bar of a page says and offers, or nil when there is nothing to do and nothing was sent.
  func answer(_ place: Place) -> Answer? {
    if case .approval(let id) = place { return decisions[id].map { Answer($0.controller) } }
    return commands[place].flatMap { Answer($0, can: possible(place)) }
  }
  /// What the factory lists for an item or a ticket now. An old answer lists nothing.
  private func possible(_ place: Place) -> Set<FactoryCommand.Kind> {
    guard board.state.isFresh, let shown = board.state.value else { return [] }
    switch place {
    case .approval: return []
    case .item(let id):
      return Set(shown.item(id)?.status(in: board.state).offers.map { $0 == .resume ? .resume : .cancel } ?? [])
    case .ticket(let key):
      return queue.state.isFresh && listed(key).map(shown.canStart) == true ? [.start] : []
    }
  }

  /// Sends what the owner has confirmed, if it is still offered at this moment. `words` is the code or the reason.
  func send(_ kind: FactoryCommand.Kind, about place: Place, _ words: String = "") async {
    board.look()
    queue.look()
    guard answer(place)?.offers.contains(.command(kind)) == true else { return }
    switch (place, kind) {
    case (.approval(let id), .approve): await decisions[id]?.controller.approve(code: words.isEmpty ? nil : words)
    case (.approval(let id), .reject): await decisions[id]?.controller.reject(reason: words)
    case (.approval(let id), .withdraw): await decisions[id]?.controller.withdraw()
    case (.item(let id), .resume): await commands[place]?.send(.resume(id))
    case (.item(let id), .cancel): await commands[place]?.send(.cancel(id, reason: words.isEmpty ? nil : words))
    case (.ticket(let key), .start): await commands[place]?.send(.start(key))
    default: return
    }
    await board.refresh()
    if case .ticket = place { await queue.refresh() }
  }

  /// What must not get lost: it stands at the side until its end was read, wherever the owner goes.
  var sent: [Sent] {
    let places = decisions.keys.map(Place.approval) + commands.keys
    return places.compactMap { place in
      guard let command = command(place), let answer = answer(place) else { return nil }
      switch place {
      case .approval(let id):
        guard let decision = decisions[id], command.state != .ready || decision.isWithdrawable else { return nil }
        return Sent(place: place, title: decision.summary.title, answer: answer)
      case .item(let id):
        guard command.state != .ready else { return nil }
        return Sent(place: place, title: board.state.value?.item(id)?.title ?? "Item \(id)", answer: answer)
      case .ticket(let key):
        guard command.state != .ready else { return nil }
        return Sent(place: place, title: ticket(key)?.title ?? "Ticket \(key)", answer: answer)
      }
    }
    .sorted { $0.title < $1.title }
  }

  /// Keeps asking about what was sent from pages that are closed now. An open page asks by itself.
  func follow() async {
    for await _ in source.changes() {
      for each in sent where each.place != place || page == .board {
        if command(each.place)?.state.isUnsettled == true { await command(each.place)?.ask() }
        if case .approval(let id) = each.place { await decisions[id]?.controller.card.refresh() }
      }
    }
  }
}
