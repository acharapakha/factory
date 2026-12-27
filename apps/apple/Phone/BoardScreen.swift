import FactoryBoard
import FactoryModel
import FactoryTheme
import SwiftUI

struct BoardScreen: View {
  let queue: ScreenController<TicketQueue>
  let board: ScreenController<Board>
  let appearance: FactoryAppearance
  @Binding var path: [PhoneRoute]
  @State private var model = BoardModel()

  var body: some View {
    let boardState = board.state, queueState = queue.state
    TimelineView(.periodic(from: .now, by: 5)) { time in
      Group {
        if case .failed(let message) = model.projection.phase {
          PhoneScroll {
            FactoryEmptyState(title: "No answer", message: message, tone: .danger) {
              Button("Try again") { Task { await refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
            }
          }
        } else {
          BoardListView(projection: model.projection, selection: Binding(get: { model.selection }, set: select))
        }
      }
        .task(id: BoardModel.key(board: boardState, queue: queueState, now: time.date)) {
          await model.update(board: boardState, queue: queueState, now: time.date)
        }
    }
    .onChange(of: BoardProjection.accessRefusal(board: boardState, queue: queueState), initial: true) {
      model.clearOnAccessRefusal(board: boardState, queue: queueState)
    }
    .refreshable { await refresh() }
    .navigationTitle("Board")
    .toolbar { PhoneToolbarControls(appearance: appearance) }
  }

  private func refresh() async { async let q: Void = queue.refresh(); async let b: Void = board.refresh(); _ = await (q, b) }

  // A second tap after going back must open the same card again.
  private func select(_ key: TicketKey?) {
    model.selection = key
    guard let card = model.selectedCard else { return }
    switch card.kind {
    case .work(let id, _, _): path.append(.item(id))
    case .approval(let request): path.append(.approval(request.id))
    case .trackerInProgress, .queue: path.append(.ticket(card.id))
    }
  }
}

struct TicketDetailView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  let ticketKey: TicketKey
  let desk: FactoryDesk
  let command: CommandController
  /// The board of all tickets, because a circle shows only there.
  @State private var model = BoardModel()
  private var board: ScreenController<Board> { desk.board }
  private var queue: ScreenController<TicketQueue> { desk.queue }

  var body: some View {
    let ticket = desk.ticket(ticketKey)
    let startedItem = board.state.value?.openWork.first { $0.ticket == ticketKey }
    PhoneScroll {
      StaleBanner(state: queue.state, isAsking: queue.isAsking) { await queue.refresh() }
      if queue.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await desk.refresh() } }

      if let ticket {
        if let card = model.projection.ticket(ticket.key) {
          FactoryStateChip(card.stateWord, tone: card.tone)
        } else if startedItem != nil || ticket.isStarted { FactoryStateChip("Started", tone: .active) }
        OutsideTitleView(ticket.outsideTitle, .h2, isHeading: true)

        FactoryCard {
          FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
          FactoryKeyValueRow("Priority", value: ticket.priority.word.replacingOccurrences(of: "_", with: " ").capitalized)
          FactoryKeyValueRow("Created", value: Clock.short(ticket.createdAt))
        }

        if let startedItem {
          NavigationLink(value: PhoneRoute.item(startedItem.id)) {
            Label("Open work item", systemImage: "doc.text")
          }.buttonStyle(PhoneButtonStyle(.primary))
        } else if desk.offers(.ticket(ticketKey)).contains(.start) {
          SectionHeading(title: "Start work")
          Button("Start \(ticketKey.rawValue)…") {
            desk.confirm(.command(.start), about: .ticket(ticketKey))
          }.buttonStyle(PhoneButtonStyle(.primary))
        } else if !ticket.isStarted {
          startExplanation
        }

        SectionHeading(title: "Dependencies")
        if ticket.dependsOn.isEmpty { Text("Waits for nothing.").factoryFont(.body).foregroundStyle(theme.textSecondary) }
        else {
          FactoryCard {
            ForEach(ticket.dependsOn, id: \.key) { dep in
              let (state, tone): (String, FactoryTone) = switch dep.state {
              case .known(.closed): ("Closed", .success)
              case .known(.cancelled): ("Cancelled", .danger)
              case .known(.open): ("Open", .info)
              case .known(.unknown), .other: ("State unknown", .attention)
              }
              FactoryKeyValueRow(dep.key.rawValue, value: state, tone: tone)
            }
          }
        }
        if let url = desk.link(to: ticket) {
          Link(destination: url) { Label("Open \(ticket.key.rawValue) in tracker", systemImage: "arrow.up.right.square") }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
      } else if case .failed(let problem) = queue.state {
        // Nothing of the ticket is shown to a login that may not read the queue.
        FactoryEmptyState(title: "Could not read tickets", message: problem.text, tone: .danger) {
          Button("Try again") { Task { await queue.refresh(); await desk.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
        }
      } else if case .loading = queue.state {
        LoadingCard("Reading tickets…")
      } else {
        FactoryEmptyState(title: "Ticket not listed", message: StartHold.notListed.text, tone: .neutral)
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) { CommandDock(controller: command) }
    .refreshable { async let q: Void = queue.refresh(); async let b: Void = board.refresh(); _ = await (q, b) }
    .navigationTitle(ticketKey.rawValue).navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) { guard phase != .background else { return }; await command.run() }
    .task(id: BoardModel.key(board: board.state, queue: queue.state, now: .now)) {
      await model.update(board: board.state, queue: queue.state)
    }
  }

  @ViewBuilder
  private var startExplanation: some View {
    if !command.offers(.start) {
      Text("Starting tickets is not offered from here. Use the terminal.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if command.problem != nil || command.state.isUnsettled {
      Text("What you sent last is not settled yet. It stands below.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if command.state != .ready {
      Text("First read the result below and tap OK.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if let hold = desk.startHold(of: ticketKey) {
      Text(hold.text).factoryFont(.detail).foregroundStyle(theme.text(.attention))
    }
  }
}
