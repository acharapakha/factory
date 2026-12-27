import FactoryModel
import FactoryTheme
import SwiftUI

struct BoardScreen: View {
  @Environment(\.factoryTheme) private var theme
  let queue: ScreenController<TicketQueue>
  let board: ScreenController<Board>
  let appearance: FactoryAppearance

  var body: some View {
    PhoneScroll {
      switch queue.state {
      case .loading: LoadingCard("Asking the factory for tickets…")
      case .failed(let problem):
        FactoryEmptyState(title: "No ticket board available", message: problem.text, tone: .danger) {
          Button("Try again") { Task { await queue.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
        }
      case .fresh(let shown, _), .stale(let shown, _, _):
        StaleBanner(state: queue.state, isAsking: queue.isAsking) { await queue.refresh() }
        if let failure = shown.failure {
          FactoryBanner(tone: .attention, title: "Tracker failed at \(Clock.short(failure.at))", message: "\(failure.text) Showing the last known ticket list.")
        }
        if let answer = shown.answer {
          Text("Tracker as of \(Clock.short(answer.at)) (\(Clock.age(of: answer.at, at: Date())))\(answer.isComplete ? "" : " · list cut at \(answer.tickets.count)")")
            .factoryFont(.caption).foregroundStyle(theme.textSecondary)
          if answer.tickets.isEmpty { FactoryEmptyState(title: "No tickets", message: "The tracker returned no open tickets.", tone: .neutral) }
          else { BoardPictureSlot(tickets: answer.tickets, boardState: board.state) }
        } else {
          FactoryEmptyState(title: shown.isAsking ? "Asking the tracker…" : "No tracker answer yet", message: "Pull down to check again.", tone: .neutral)
        }
      }
    }
    .refreshable { async let q: Void = queue.refresh(); async let b: Void = board.refresh(); _ = await (q, b) }
    .navigationTitle("Board")
    .toolbar { PhoneToolbarControls(appearance: appearance) }
  }
}

struct StartConfirmation: Identifiable, Equatable {
  let ticketKey: TicketKey, title: String, project: String?
  var id: TicketKey { ticketKey }
  func closureReason(command: CommandController, board: ScreenController<Board>, queue: ScreenController<TicketQueue>) -> String? {
    if !command.offers(.start(ticketKey), board, queue) {
      return command.startHold(of: ticketKey, board, queue)?.text ?? "This ticket can no longer be started right now. Nothing was sent."
    }
    let live = queue.state.value?.answer?.tickets.first { $0.key == ticketKey }
    guard let live, live.title == title, board.state.value?.project == project else {
      return "The ticket details changed while you were confirming. Read them again before starting. Nothing was sent."
    }
    return nil
  }
}

struct TicketDetailView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  let initialTicket: TicketQueue.Ticket
  let board: ScreenController<Board>
  let queue: ScreenController<TicketQueue>
  let appearance: FactoryAppearance
  @State private var command: CommandController
  @State private var confirmation: StartConfirmation?
  @State private var closedNotice: String?

  init(initialTicket: TicketQueue.Ticket, board: ScreenController<Board>, queue: ScreenController<TicketQueue>, source: any FactorySource, appearance: FactoryAppearance) {
    self.initialTicket = initialTicket; self.board = board; self.queue = queue; self.appearance = appearance
    _command = State(initialValue: CommandController(source, about: .ticket(initialTicket.key)))
  }

  private var ticketKey: TicketKey { initialTicket.key }
  private var liveTicket: TicketQueue.Ticket? { queue.state.value?.answer?.tickets.first { $0.key == ticketKey } }
  private var canStart: Bool { command.offers(.start(ticketKey), board, queue) }
  private func syncConfirmation() {
    if let active = confirmation, let reason = active.closureReason(command: command, board: board, queue: queue) {
      confirmation = nil; closedNotice = reason
    }
  }

  var body: some View {
    let hasAnswer = queue.state.value?.answer != nil
    let ticket = liveTicket ?? (hasAnswer ? nil : initialTicket)
    let startedItem = board.state.value?.openWork.first { $0.ticket == ticketKey }
    PhoneScroll {
      StaleBanner(state: queue.state, isAsking: queue.isAsking) { await queue.refresh() }
      if queue.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() } }
      CommandStatusBanner(controller: command)
      ConfirmationClosedBanner(message: $closedNotice)

      if let ticket {
        FactoryStateChip(
          startedItem != nil || ticket.isStarted ? "Started" : ticket.isReady ? "Ready" : "Blocked",
          tone: startedItem != nil || ticket.isStarted ? .active : ticket.isReady ? .success : .attention)
        Text(verbatim: ticket.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)

        FactoryCard {
          FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
          FactoryKeyValueRow("Priority", value: ticket.priority.word.replacingOccurrences(of: "_", with: " ").capitalized)
          FactoryKeyValueRow("Created", value: Clock.short(ticket.createdAt))
        }

        if let startedItem {
          NavigationLink(value: PhoneRoute.item(startedItem.id)) {
            Label("Open work item", systemImage: "doc.text")
          }.buttonStyle(PhoneButtonStyle(.primary))
        } else if canStart {
          SectionHeading(title: "Start work")
          Button("Start \(ticketKey.rawValue)…") {
            closedNotice = nil
            confirmation = StartConfirmation(
              ticketKey: ticketKey, title: ticket.title, project: board.state.value?.project)
          }.buttonStyle(PhoneButtonStyle(.primary))
        } else if !ticket.isStarted {
          startExplanation
        }

        SectionHeading(title: "Dependencies")
        if ticket.dependsOn.isEmpty { Text("Waits for nothing.").factoryFont(.body).foregroundStyle(theme.textSecondary) }
        else {
          FactoryCard {
            ForEach(ticket.dependsOn, id: \.key) { dep in
              let tone: FactoryTone = switch dep.state { case .known(.closed): .success; case .known(.cancelled): .danger; case .known(.open): .info; default: .attention }
              FactoryKeyValueRow(dep.key.rawValue, value: dep.state.word.replacingOccurrences(of: "_", with: " ").capitalized, tone: tone)
            }
          }
        }
        if let url = ticket.url {
          Link(destination: url) { Label("Open \(ticket.key.rawValue) in tracker", systemImage: "arrow.up.right.square") }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
      } else {
        FactoryEmptyState(title: "Ticket not listed", message: StartHold.notListed.text, tone: .neutral)
      }
    }
    .refreshable { async let q: Void = queue.refresh(); async let b: Void = board.refresh(); _ = await (q, b) }
    .navigationTitle(ticketKey.rawValue).navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) { guard phase != .background else { return }; await command.run() }
    .onChange(of: board.state) { syncConfirmation() }
    .onChange(of: queue.state) { syncConfirmation() }
    .onChange(of: command.state) { syncConfirmation() }
    .onChange(of: command.problem) { syncConfirmation() }
    .sheet(item: $confirmation) { active in
      FactoryThemeRoot(appearance: appearance) {
        let valid = active.closureReason(command: command, board: board, queue: queue) == nil
        PhoneSheet(title: "Start ticket", onClose: { confirmation = nil }) {
          Text("Start \(active.ticketKey.rawValue)?").factoryFont(.h2).foregroundStyle(theme.heading)
          FactoryCard {
            Text(verbatim: active.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            if let project = active.project { FactoryKeyValueRow("Project", value: project) }
            FactoryKeyValueRow("Ticket", value: active.ticketKey.rawValue, monospacedValue: true)
          }
          Text("The factory accepts this ticket and begins work as soon as a run slot is free.").factoryFont(.body).foregroundStyle(theme.text)
          Button("Start \(active.ticketKey.rawValue)") {
            if let reason = active.closureReason(command: command, board: board, queue: queue) { confirmation = nil; closedNotice = reason; return }
            confirmation = nil
            Task {
              if await !command.send(.start(active.ticketKey), board, queue) {
                closedNotice = active.closureReason(command: command, board: board, queue: queue) ?? "This ticket can no longer be started right now. Nothing was sent."
              }
              async let b: Void = board.refresh(); async let q: Void = queue.refresh(); _ = await (b, q)
            }
          }.buttonStyle(PhoneButtonStyle(.primary)).disabled(!valid)
        }
      }
    }
  }

  @ViewBuilder
  private var startExplanation: some View {
    if !command.offers(.start) {
      Text("Starting tickets is not offered from here. Use the terminal.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if command.problem != nil || command.state.isUnsettled {
      Text("Wait for the current request above to be resolved first.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if command.state != .ready {
      Text("Dismiss the notice above with OK before trying again.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else if let hold = command.startHold(of: ticketKey, board, queue) {
      Text(hold.text).factoryFont(.detail).foregroundStyle(theme.text(.attention))
    }
  }
}
