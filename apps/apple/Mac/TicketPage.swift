import FactoryBoard
import FactoryModel
import FactoryTheme
import SwiftUI

/// One ticket of the tracker, from which work can be started.
struct TicketPage: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let key: TicketKey

  var body: some View {
    AnsweredPage(desk: desk, place: .ticket(key)) { Document { page } }
      .task { await desk.queue.run() }
      .task { await desk.core.command(.ticket(key))?.run() }
  }

  @ViewBuilder private var page: some View {
    if let ticket = desk.core.ticket(key) {
      let hold = desk.core.startHold(of: key)
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        HStack(spacing: FactorySpacing.md) {
          let card = BoardProjection.ticket(key, board: desk.board.state, queue: desk.queue.state)
          if let card, card.stateWord == BoardQueueState.look.word {
            FactoryStateChip(card.stateWord, tone: card.tone)
          } else if desk.listed(key) != nil {
            FactoryStateChip(hold.word, tone: hold == nil ? .success : .neutral)
          }
          Text(verbatim: key.rawValue).factoryFont(.detail).foregroundStyle(theme.textSecondary)
        }
        Text(verbatim: ticket.title).factoryFont(.h2).foregroundStyle(theme.textStrong)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityAddTraits(.isHeader)
      }
      Answered(controller: desk.board) { board in
        let items = board.items.filter { $0.ticket == key }
        if !items.isEmpty {
          TitledCard(title: "Its work here") {
            ForEach(items) { item in
              Words(item.status(in: desk.board.state).now)
              Button("Open the item") { desk.open(.item(item.id)) }.buttonStyle(DeskButton(isMain: true))
            }
          }
        }
      }
      Answered(controller: desk.queue) { _ in
        if desk.listed(key) == nil {
          Words("The ticket is no longer in the queue. This is how it was when you opened it.", tone: .attention)
        } else if let hold {
          Words(hold.text, tone: .attention)
        }
        facts(ticket)
      }
    }
  }

  private func facts(_ ticket: TicketQueue.Ticket) -> some View {
    TitledCard(title: "In the tracker") {
      FactoryKeyValueRow("Priority", value: ticket.priority == .known(.none) ? "None" : ticket.priority.word)
      FactoryKeyValueRow("Written", value: Clock.short(ticket.createdAt))
      FactoryKeyValueRow(
        "Waits for", value: ticket.holding.isEmpty ? "Nothing" : ticket.holding.joined(separator: "; "))
      if let url = ticket.url {
        Link("Read it in the tracker", destination: url).factoryFont(.bodyStrong).foregroundStyle(theme.link)
      }
    }
  }
}

extension TicketQueue.Ticket {
  /// The tickets that hold this one up, each with why.
  var holding: [String] {
    dependsOn.filter(\.holdsUp).map { on in
      switch on.state {
      case .known(.cancelled): "\(on.key), which was cancelled"
      case .known(.open): on.key.rawValue
      default: "\(on.key), whose state is unknown"
      }
    }
  }
}

extension StartHold? {
  var word: String {
    switch self {
    case nil: "Ready"
    case .openWork: "Ready, but not now"
    case .waitsFor: "Waiting"
    case .started: "Started"
    case .notCurrent, .trackerSilent, .notListed: "Not certain"
    }
  }
}
