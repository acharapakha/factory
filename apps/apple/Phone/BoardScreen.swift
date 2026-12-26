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
          FactoryBanner(tone: .attention, title: "Tracker failed at \(Clock.short(failure.at))", message: "\(failure.reason) Showing the last known ticket list.")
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

struct TicketStartEligibility {
  static func canStart(
    _ ticket: TicketQueue.Ticket, board: ScreenState<Board>, queue: ScreenState<TicketQueue>,
    offersStart: Bool, commandState: CommandState, commandProblem: SourceProblem?, now: Date = Date()
  ) -> Bool {
    guard offersStart, commandProblem == nil, commandState == .ready,
      board.isFresh(at: now), queue.isFresh(at: now), let shown = board.value
    else { return false }
    return shown.canStart(ticket)
  }
}

struct TicketDetailView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  let ticket: TicketQueue.Ticket
  let board: ScreenController<Board>
  let queue: ScreenController<TicketQueue>
  let appearance: FactoryAppearance

  @State private var command: CommandController
  @State private var confirmingStart = false

  init(
    ticket: TicketQueue.Ticket, board: ScreenController<Board>, queue: ScreenController<TicketQueue>,
    source: any FactorySource, appearance: FactoryAppearance
  ) {
    self.ticket = ticket; self.board = board; self.queue = queue; self.appearance = appearance
    _command = State(initialValue: CommandController(source, about: .ticket(ticket.key)))
  }

  private var canStart: Bool {
    TicketStartEligibility.canStart(
      ticket, board: board.state, queue: queue.state, offersStart: command.offers(.start),
      commandState: command.state, commandProblem: command.problem)
  }

  var body: some View {
    let startedItem = board.state.value?.items.first { $0.ticket == ticket.key && !(board.state.value?.ended.contains($0) ?? false) }
    PhoneScroll {
      StaleBanner(state: queue.state, isAsking: queue.isAsking) { await queue.refresh() }
      if queue.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() } }
      CommandStatusBanner(controller: command)

      FactoryStateChip(
        startedItem != nil || ticket.isStarted ? "Started" : ticket.isReady ? "Ready" : "Blocked",
        tone: startedItem != nil || ticket.isStarted ? .active : ticket.isReady ? .success : .attention)
      Text(verbatim: ticket.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)

      FactoryCard {
        FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
        FactoryKeyValueRow("Priority", value: ticket.priority.word.capitalized)
        FactoryKeyValueRow("Created", value: Clock.short(ticket.createdAt))
      }

      if let startedItem {
        NavigationLink(value: PhoneRoute.item(startedItem.id)) {
          Label("Open work item", systemImage: "doc.text")
        }.buttonStyle(PhoneButtonStyle(.primary))
      } else if canStart {
        SectionHeading(title: "Start work")
        Button("Start \(ticket.key.rawValue)…") { confirmingStart = true }
          .buttonStyle(PhoneButtonStyle(.primary))
      } else if ticket.isReady, !ticket.isStarted {
        if !command.offers(.start) {
          Text("Starting tickets is not offered from here. Use the terminal.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
        } else if !board.state.isFresh || !queue.state.isFresh {
          Text("Refresh first to verify this ticket is still ready before starting.").factoryFont(.detail).foregroundStyle(theme.text(.attention))
        } else if command.state != .ready {
          Text("Dismiss the notice above with OK before trying again.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
        }
      }

      SectionHeading(title: "Dependencies")
      if ticket.dependsOn.isEmpty { Text("Waits for nothing.").factoryFont(.body).foregroundStyle(theme.textSecondary) }
      else {
        FactoryCard {
          ForEach(ticket.dependsOn, id: \.key) { dep in
            let tone: FactoryTone = switch dep.state { case .known(.closed): .success; case .known(.cancelled): .danger; case .known(.open): .info; default: .attention }
            FactoryKeyValueRow(dep.key.rawValue, value: dep.state.word.capitalized, tone: tone)
          }
        }
      }
      if let url = ticket.url {
        Link(destination: url) { Label("Open \(ticket.key.rawValue) in tracker", systemImage: "arrow.up.right.square") }
          .buttonStyle(PhoneButtonStyle(.secondary))
      }
    }
    .refreshable { async let q: Void = queue.refresh(); async let b: Void = board.refresh(); _ = await (q, b) }
    .navigationTitle(ticket.key.rawValue).navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      await command.run()
    }
    #if DEBUG
      .onAppear {
        if canStart, PhoneLaunchOptions.autoAction == "confirmStart" { confirmingStart = true }
      }
      .onChange(of: canStart) {
        if canStart, PhoneLaunchOptions.autoAction == "confirmStart" { confirmingStart = true }
      }
    #endif
    .onChange(of: canStart) { if !canStart { confirmingStart = false } }
    .sheet(isPresented: $confirmingStart) {
      FactoryThemeRoot(appearance: appearance) {
        PhoneSheet(title: "Start ticket", onClose: { confirmingStart = false }) {
          Text("Start \(ticket.key.rawValue)?").factoryFont(.h2).foregroundStyle(theme.heading)
          FactoryCard {
            Text(verbatim: ticket.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            if let project = board.state.value?.project {
              FactoryKeyValueRow("Project", value: project)
            }
            FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
          }
          Text("The factory accepts this ticket and begins work as soon as a run slot is free.")
            .factoryFont(.body).foregroundStyle(theme.text)
          Button("Start \(ticket.key.rawValue)") {
            confirmingStart = false
            Task {
              await command.send(.start(ticket.key))
              async let b: Void = board.refresh(); async let q: Void = queue.refresh(); _ = await (b, q)
            }
          }.buttonStyle(PhoneButtonStyle(.primary))
        }
      }
    }
  }
}
