import FactoryModel
import FactoryTheme
import Foundation
import Observation

/// Where the owner is in the window, what was opened there, and what was sent from it.
@Observable
final class Desk {
  enum Page: Hashable { case needsYou, board }
  /// What can be opened is what a command can be about.
  typealias Place = FactoryCommand.Subject

  /// A request as it was when the owner opened it.
  @Observable
  final class Decision {
    /// Nil when only the note of its approval is known, from before this start of the app.
    let summary: ApprovalSummary?
    let controller: ApprovalController
    /// The review stands with the item, not with the request.
    let detail: ScreenController<ItemDetail>?
    /// When the owner has read that it is approved. Whether that can be taken back is what a card from after that says.
    fileprivate(set) var approvedAt: Date?

    init(_ summary: ApprovalSummary, board: ScreenController<Board>, _ source: any FactorySource) {
      self.summary = summary
      controller = ApprovalController(summary, board: board, source)
      detail = summary.item.map { .detail(of: $0, source) }
    }
    init(noted id: ApprovalID, _ digest: Digest, board: ScreenController<Board>, _ source: any FactorySource) {
      (summary, detail) = (nil, nil)
      controller = ApprovalController(id, digest: digest, board: board, source)
    }
    var id: ApprovalID { controller.id }
    var title: String { summary?.title ?? controller.card.state.value?.title ?? "Request \(id)" }
    var isWithdrawalOpen: Bool {
      switch controller.card.state {
      case .fresh(let card, let readAt), .stale(let card, let readAt, _):
        card.isWithdrawable || approvedAt.map { readAt < $0 } ?? false
      case .failed(.gone): false
      case .loading, .failed: approvedAt != nil
      }
    }
  }
  /// An item or a ticket that was opened.
  final class Errand {
    let command: CommandController
    let detail: ScreenController<ItemDetail>?
    /// As it was at the last look. A ticket leaves the queue when its work begins.
    fileprivate(set) var ticket: TicketQueue.Ticket?
    init(_ place: Place, _ ticket: TicketQueue.Ticket?, _ source: any FactorySource) {
      command = CommandController(source, about: place)
      detail = if case .item(let id) = place { .detail(of: id, source) } else { nil }
      self.ticket = ticket
    }
  }
  /// Something that the owner sent and whose end is not known, not read yet, or can still be taken back.
  struct Sent: Identifiable {
    let place: Place
    let title: String
    let state: String
    let tone: FactoryTone
    var id: Place { place }
  }

  let source: any FactorySource
  let board: ScreenController<Board>
  let queue: ScreenController<TicketQueue>
  var page = Page.needsYou { didSet { if page != oldValue { goBack() } } }
  private(set) var place: Place?
  private(set) var confirming: Confirmation?
  /// Why the last confirmation closed by itself or sent nothing.
  private(set) var note: String?
  private(set) var decisions: [ApprovalID: Decision] = [:]
  private(set) var errands: [Place: Errand] = [:]
  /// One question at a time for each request, wherever the owner goes: the factory knows only the last one.
  @ObservationIgnored private var preparing: [ApprovalID: Task<Void, Never>] = [:]
  /// Whether the approvals from before this start of the app are taken up.
  @ObservationIgnored private var isRestored = false
  /// Only asked what is offered. It sends nothing.
  @ObservationIgnored private let offering: CommandController

  init(_ source: any FactorySource) {
    self.source = source
    board = .board(source)
    queue = .queue(source)
    offering = CommandController(source)
  }

  func decision(_ id: ApprovalID) -> Decision? { decisions[id] }
  func ticket(_ key: TicketKey) -> TicketQueue.Ticket? { listed(key) ?? errands[.ticket(key)]?.ticket }
  func listed(_ key: TicketKey) -> TicketQueue.Ticket? {
    queue.state.value?.answer?.tickets.first { $0.key == key }
  }
  /// Why the work on a ticket can't be started now. The board, the page and the button all ask this.
  func hold(on key: TicketKey) -> StartHold? { offering.startHold(of: key, board, queue) }
  func command(_ place: Place) -> CommandController? {
    if case .approval(let id) = place { decisions[id]?.controller.command } else { errands[place]?.command }
  }

  // MARK: Going from one to another

  func open(_ next: Place) {
    switch next {
    case .approval(let id):
      let known = decisions[id]
      // A decision stays until its end was read, so that no other one is given beside it or takes its result.
      if let summary = board.state.value?.approvals.first(where: { $0.id == id }),
        known?.controller.command.state ?? .ready == .ready, known?.controller.digest != summary.digest
      {
        decisions[id] = Decision(summary, board: board, source)
      }
      if decisions[id] == nil { return }
    case .ticket(let key):
      guard let ticket = ticket(key) else { return }
      if errands[next] == nil { errands[next] = Errand(next, ticket, source) }
      errands[next]?.ticket = ticket
    case .item:
      if errands[next] == nil { errands[next] = Errand(next, nil, source) }
    }
    goBack()
    place = next
    page = .needsYou
    tidy()
  }
  func leave() {
    goBack()
    place = nil
    tidy()
  }

  /// Opens what the request asks for now, after it has changed. Whoever has gone elsewhere meanwhile stays there.
  func openAnew(_ decision: Decision) async {
    let place = Place.approval(decision.id)
    await board.refresh()
    if page == .needsYou, self.place == place, decisions[decision.id] === decision { open(place) }
  }

  /// Asks again for all that is on the screen.
  func refresh() async {
    var asked: [@MainActor () async -> Void] = [board.refresh]
    if page == .board {
      asked.append(queue.refresh)
    } else if let place {
      if let command = command(place) { asked.append(command.ask) }
      switch place {
      case .approval(let id):
        if let decision = decisions[id] { asked.append(decision.controller.card.refresh) }
        if let detail = decisions[id]?.detail { asked.append(detail.refresh) }
      case .item: if let detail = errands[place]?.detail { asked.append(detail.refresh) }
      case .ticket: asked.append(queue.refresh)
      }
    }
    await withTaskGroup { all in for ask in asked { all.addTask { await ask() } } }
  }

  /// Forgets what is closed and has nothing open: a change can be large.
  private func tidy() {
    decisions = decisions.filter { .approval($0) == place || isOutstanding($1) }
    errands = errands.filter { $0 == place || $1.command.state != .ready }
  }
  private func isOutstanding(_ decision: Decision) -> Bool {
    decision.controller.command.state != .ready || decision.isWithdrawalOpen
  }

  // MARK: Commands

  /// What the bar of a page says and offers, or nil when there is nothing to do and nothing was sent.
  func answer(_ place: Place) -> Answer? {
    switch place {
    case .approval(let id): return decisions[id].map { Answer($0.controller) }
    case .item(let id):
      let item = board.state.value?.item(id)
      let seen = item?.record.version
      return answer(
        place, [.resume(id, seen: seen), .cancel(id, seen: seen, reason: nil)],
        item?.status(in: board.state).offers.isEmpty == false)
    case .ticket(let key): return answer(place, [.start(key, seen: listed(key))], hold(on: key) == nil)
    }
  }
  private func answer(_ place: Place, _ actions: [FactoryCommand.Action], _ isListed: Bool) -> Answer? {
    guard let command = errands[place]?.command else { return nil }
    return Answer(command, offers: actions.filter { command.offers($0, board, queue) }.map(\.kind), isListed: isListed)
  }

  /// Begins to ask for a yes. It is about what is on the screen now.
  func confirm(_ what: Confirmation.What, about place: Place) {
    note = nil
    guard let facts = facts(what, place) else {
      confirming = nil
      return
    }
    let mine = Confirmation(what: what, place: place, facts: facts, isPrepared: what != .command(.approve))
    confirming = mine
    guard !mine.isPrepared, case .approval(let id) = place, let decision = decisions[id] else { return }
    preparing[id] = Task { [before = preparing[id]] in
      await before?.value
      // Whoever has gone back meanwhile gets no question, and an earlier question never answers for a later one.
      guard confirming?.id == mine.id else { return }
      await decision.controller.prepare()
      if confirming?.id == mine.id { confirming?.isPrepared = true }
    }
  }
  func goBack() { (confirming, note) = (nil, nil) }

  /// Whether what is being confirmed is still what was shown, and still offered.
  var isConfirmationValid: Bool { confirming.map { facts($0.what, $0.place) == $0.facts } ?? true }
  /// Closes a confirmation that no longer fits, and says why.
  func checkConfirmation() {
    guard !isConfirmationValid, let old = confirming else { return }
    confirming = nil
    let isOffered = facts(old.what, old.place) != nil
    note =
      old.what == .giveUp
      ? "The confirmation was closed, because there is news about what you sent. Nothing was forgotten."
      : !isOffered
        ? "The confirmation was closed, because this is not offered any more. Nothing was sent."
        : "The confirmation was closed, because this has changed since you opened it. Nothing was sent. Read it again."
  }

  /// What a confirmation is about, or nil when that is not offered now.
  private func facts(_ what: Confirmation.What, _ place: Place) -> Confirmation.Facts? {
    guard case .command(let kind) = what else {
      return command(place).flatMap { $0.state.canGiveUp ? $0.state.command?.id : nil }.map(Confirmation.Facts.sent)
    }
    guard answer(place)?.offers.contains(.command(kind)) == true else { return nil }
    return switch place {
    case .approval(let id): decisions[id].map { .request($0.controller.digest) }
    case .item(let id): board.state.value?.item(id).map { .item($0.record) }
    case .ticket(let key): listed(key).map(Confirmation.Facts.ticket)
    }
  }

  /// Does what the owner has said yes to in exactly this confirmation, if it is still so. `words` is the code or the
  /// reason.
  func carryOut(_ id: Confirmation.ID, _ words: String = "") async {
    checkConfirmation()
    guard let confirming, confirming.id == id, confirming.isPrepared, let command = command(confirming.place) else {
      return
    }
    let place = confirming.place
    self.confirming = nil
    guard case .command(let kind) = confirming.what else {
      if await !command.giveUp() { note = "This device can't stop asking now. Unlock it and try again." }
      return tidy()
    }
    let approval = if case .approval(let id) = place { decisions[id]?.controller } else { ApprovalController?.none }
    let isSent =
      switch (confirming.facts, kind) {
      case (.request, .approve): await approval?.approve(code: words.isEmpty ? nil : words) ?? false
      case (.request, .reject): await approval?.reject(reason: words) ?? false
      case (.request, .withdraw): await approval?.withdraw() ?? false
      // These carry what the confirmation showed. The source compares it with what is so now.
      case (.item(let item), .resume): await command.send(.resume(item.id, seen: item.version), board, queue)
      case (.item(let item), .cancel):
        await command.send(
          .cancel(item.id, seen: item.version, reason: words.isEmpty ? nil : words), board, queue)
      case (.ticket(let ticket), .start): await command.send(.start(ticket.key, seen: ticket), board, queue)
      default: false
      }
    if !isSent { note = "This is not offered any more. Nothing was sent." }
    await board.refresh()
    if case .ticket = place { await queue.refresh() }
  }

  /// The owner has read how it ended.
  func understood(_ place: Place) {
    if case .approval(let id) = place, let decision = decisions[id],
      case .done(let command) = decision.controller.command.state
    {
      decision.approvedAt = command.action.kind == .approve ? .now : nil
      Task { await decision.controller.card.refresh() }
    }
    command(place)?.dismiss()
    tidy()
  }

  /// What must not get lost: it stands at the side wherever the owner goes.
  var sent: [Sent] {
    let requests = decisions.values.filter(isOutstanding).map { decision in
      let answer = Answer(decision.controller)
      let isAsked = decision.controller.command.state == .ready && !decision.controller.canWithdraw
      return Sent(
        place: .approval(decision.id), title: decision.title,
        state: isAsked ? "You approved this. Not known now whether it can be taken back." : answer.title,
        tone: isAsked ? .info : answer.tone)
    }
    let others = errands.filter { $1.command.state != .ready }.compactMap { place, _ in
      answer(place).map { Sent(place: place, title: title(place), state: $0.title, tone: $0.tone) }
    }
    return (requests + others).sorted { $0.title < $1.title }
  }
  private func title(_ place: Place) -> String {
    switch place {
    case .approval(let id): decisions[id]?.title ?? "Request \(id)"
    case .item(let id): board.state.value?.item(id)?.title ?? "Item \(id)"
    case .ticket(let key): ticket(key)?.title ?? "Ticket \(key)"
    }
  }

  /// Keeps asking about what was sent from pages that are closed now. An open page asks by itself.
  func follow() async {
    await restore()
    for await _ in source.changes() { await followOnce() }
  }
  /// Takes up the approvals of which the owner has not seen the end before the app was started anew. Without that nothing
  /// would lead to one that can still be taken back, for the factory no longer lists it.
  private func restore() async {
    guard !isRestored, let noted = try? await source.unsettled() else { return }
    for case .approve(let id, let digest, _) in noted.map(\.action) where decisions[id] == nil {
      let decision = Decision(noted: id, digest, board: board, source)
      await decision.controller.command.ask()
      if decision.controller.command.problem != nil { return }
      // The owner was quicker with the OK. Then only a card can say more.
      if decision.controller.command.state == .ready { decision.approvedAt = .now }
      if decisions[id] == nil { decisions[id] = decision }
      await decision.controller.card.refresh()
    }
    isRestored = true
  }
  func followOnce() async {
    await restore()
    let open = page == .needsYou ? place : nil
    for each in sent where each.place != open && command(each.place)?.state.isUnsettled == true {
      await command(each.place)?.ask()
    }
    // A card can hold a long change, so it is read again only for as long as it can say something new.
    for decision in decisions.values
    where .approval(decision.id) != open && decision.controller.command.state == .ready
      && decision.isWithdrawalOpen
    { await decision.controller.card.refresh() }
    tidy()
  }
}
