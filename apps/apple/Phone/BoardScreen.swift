import FactoryModel
import FactoryTheme
import SwiftUI

struct BoardScreen: View {
  @Environment(\.factoryTheme) private var theme
  let queue: ScreenController<TicketQueue>
  let board: ScreenController<Board>
  let appearance: FactoryAppearance

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) {
        switch queue.state {
        case .loading:
          FactoryCard {
            HStack(spacing: FactorySpacing.md) {
              ProgressView()
              Text("Asking the factory for tickets…")
                .factoryFont(.bodyStrong)
                .foregroundStyle(theme.heading)
            }
          }
        case .failed(let problem):
          FactoryEmptyState(
            title: "No ticket board available",
            message: problem.text,
            tone: .danger
          ) {
            Button("Try again") { Task { await queue.refresh() } }
              .buttonStyle(PhoneButtonStyle(.primary))
          }
        case .fresh(let shown, _), .stale(let shown, _, _):
          StaleBanner(state: queue.state, isAsking: queue.isAsking) { await queue.refresh() }
          if let failure = shown.failure {
            FactoryBanner(
              tone: .attention,
              title: "Tracker failed at \(Clock.short(failure.at))",
              message: "\(failure.reason) Showing the last known ticket list."
            )
          }
          if let answer = shown.answer {
            Text(
              "Tracker as of \(Clock.short(answer.at)) (\(Clock.age(of: answer.at, at: Date())))\(answer.isComplete ? "" : " · list cut at \(answer.tickets.count)")"
            )
            .factoryFont(.caption)
            .foregroundStyle(theme.textSecondary)
            if answer.tickets.isEmpty {
              FactoryEmptyState(
                title: "No tickets",
                message: "The tracker returned no open tickets for this project.",
                tone: .neutral
              )
            } else {
              BoardPictureSlot(tickets: answer.tickets, board: board.state.value)
            }
          } else {
            FactoryEmptyState(
              title: shown.isAsking ? "Asking the tracker…" : "No tracker answer yet",
              message: "Pull down to check again.",
              tone: .neutral
            )
          }
        }
      }
      .padding(FactorySpacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(theme.background.ignoresSafeArea())
    .refreshable {
      async let q: Void = queue.refresh()
      async let b: Void = board.refresh()
      await q
      await b
    }
    .navigationTitle("Board")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) { ThemeToggleButton(appearance: appearance) }
    }
  }
}

struct TicketDetailView: View {
  @Environment(\.factoryTheme) private var theme
  let ticket: TicketQueue.Ticket

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) {
        FactoryStateChip(
          ticket.isStarted ? "Started" : ticket.isReady ? "Ready" : "Blocked",
          tone: ticket.isStarted ? .active : ticket.isReady ? .success : .attention
        )
        Text(verbatim: ticket.title)
          .factoryFont(.h2)
          .foregroundStyle(theme.heading)
          .fixedSize(horizontal: false, vertical: true)
        FactoryCard {
          FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
          FactoryKeyValueRow("Priority", value: ticket.priority.word.capitalized)
          FactoryKeyValueRow("Created", value: Clock.short(ticket.createdAt))
        }
        SectionHeading(title: "Dependencies")
        if ticket.dependsOn.isEmpty {
          Text("Waits for nothing.")
            .factoryFont(.body)
            .foregroundStyle(theme.textSecondary)
        } else {
          FactoryCard {
            ForEach(ticket.dependsOn, id: \.key) { dep in
              let tone: FactoryTone =
                switch dep.state {
                case .known(.closed): .success
                case .known(.cancelled): .danger
                case .known(.unknown), .other: .attention
                case .known(.open): .info
                }
              FactoryKeyValueRow(dep.key.rawValue, value: dep.state.word.capitalized, tone: tone)
            }
          }
        }
        if let url = ticket.url {
          Link(destination: url) {
            Label("Open \(ticket.key.rawValue) in tracker", systemImage: "arrow.up.right.square")
          }
          .buttonStyle(PhoneButtonStyle(.secondary))
        }
      }
      .padding(FactorySpacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(theme.background.ignoresSafeArea())
    .navigationTitle(ticket.key.rawValue)
    .navigationBarTitleDisplayMode(.inline)
  }
}
