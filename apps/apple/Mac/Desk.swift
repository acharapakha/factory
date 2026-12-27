import FactoryModel
import FactoryTheme
import Foundation
import Observation

/// Where the owner is in the window. What is opened and what was sent lies on the core's desk.
@Observable
final class Desk {
  enum Page: Hashable { case needsYou, board }
  /// What can be opened is what a command can be about.
  typealias Place = FactoryCommand.Subject

  /// Something that was sent and that the owner has not put away, as the side of the window shows it.
  struct Sent: Identifiable {
    let place: Place
    let title: String
    let state: String
    let tone: FactoryTone
    var id: Place { place }
  }

  let core: FactoryDesk
  var board: ScreenController<Board> { core.board }
  var queue: ScreenController<TicketQueue> { core.queue }
  var page = Page.needsYou { didSet { if page != oldValue { core.goBack() } } }
  private(set) var place: Place?
  /// Of the item that is open, or that the open request is about.
  private(set) var detail: ScreenController<ItemDetail>?
  @ObservationIgnored private var detailed: ItemID?

  init(_ core: FactoryDesk) { self.core = core }

  // MARK: Going from one to another

  func open(_ next: Place) {
    guard core.open(next) else { return }
    if let place { core.close(place) }
    core.goBack()
    place = next
    page = .needsYou
    let item: ItemID? =
      switch next {
      case .approval(let id): core.approval(id)?.listed?.item
      case .item(let id): id
      case .ticket: nil
      }
    show(item)
  }
  func leave() {
    if let place { core.close(place) }
    core.goBack()
    place = nil
    show(nil)
  }
  private func show(_ item: ItemID?) {
    guard item != detailed else { return }
    detailed = item
    detail = item.map { .detail(of: $0, core.source) }
  }

  /// Opens what the request asks for now, after it has changed. Whoever has gone elsewhere meanwhile stays there.
  func openAnew(_ approval: ApprovalController) async {
    let place = Place.approval(approval.id)
    await board.refresh()
    if page == .needsYou, self.place == place, core.approval(approval.id) === approval { open(place) }
  }

  /// Asks again for all that is on the screen.
  func refresh() async {
    var asked: [@MainActor () async -> Void] = [board.refresh]
    if page == .board {
      asked.append(queue.refresh)
    } else if let place {
      if let command = core.command(place) { asked.append(command.ask) }
      if let detail { asked.append(detail.refresh) }
      switch place {
      case .approval(let id): if let approval = core.approval(id) { asked.append(approval.card.refresh) }
      case .ticket: asked.append(queue.refresh)
      case .item: break
      }
    }
    await withTaskGroup { all in for ask in asked { all.addTask { await ask() } } }
  }

  // MARK: What the owner can do

  func listed(_ key: TicketKey) -> TicketQueue.Ticket? {
    queue.state.value?.answer?.tickets.first { $0.key == key }
  }

  /// What the bar of a page says and offers, or nil when there is nothing to do and nothing was sent.
  func answer(_ place: Place) -> Answer? {
    let isListed: Bool
    switch place {
    case .approval(let id): return core.approval(id).map(Answer.init)
    case .item(let id): isListed = board.state.value?.item(id)?.status(in: board.state).offers.isEmpty == false
    case .ticket(let key): isListed = core.startHold(of: key) == nil
    }
    if core.confirmation?.subject == place && core.confirmationStatus == .checking { return .checking }
    return core.command(place).flatMap { Answer($0, offers: core.offers(place), isListed: isListed) }
  }

  /// What must not get lost: it stands at the side wherever the owner goes.
  var sent: [Sent] {
    core.outstanding.compactMap { place in
      let title = core.title(of: place)
      if case .approval(let id) = place, let approval = core.approval(id), approval.command.state == .ready,
        !approval.canWithdraw
      {
        return Sent(
          place: place, title: title, state: "You approved this. Not known now whether it can be taken back.",
          tone: .info)
      }
      return answer(place).map { Sent(place: place, title: title, state: $0.title, tone: $0.tone) }
    }
    .sorted { $0.title < $1.title }
  }
}
