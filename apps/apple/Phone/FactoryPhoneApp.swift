import FactoryModel
import FactoryStandIn
import SwiftUI

@main
struct FactoryPhoneApp: App {
  /// The only place that knows which factory the screens show.
  private let source: any FactorySource = StandInSource(.fromLaunch)

  var body: some Scene {
    WindowGroup {
      BoardScreen(source: source)
    }
  }
}

/// The first screen, to build on. It shows the list and what one item does.
struct BoardScreen: View {
  @Environment(\.scenePhase) private var phase
  @State private var board: ScreenController<Board>

  init(source: any FactorySource) {
    _board = State(initialValue: .board(source))
  }

  var body: some View {
    NavigationStack {
      Group {
        switch board.state {
        case .loading: ProgressView("Asking the factory")
        case .failed(let problem):
          ContentUnavailableView("No answer", systemImage: "wifi.slash", description: Text(problem.text))
        case .fresh(let shown, _), .stale(let shown, _, _):
          List(shown.items) { item in
            NavigationLink(value: item.id) {
              VStack(alignment: .leading) {
                Text("\(item.status.attention.mark) \(item.ticket.rawValue)").font(.headline)
                Text(item.title ?? "No title").lineLimit(2)
              }
            }
          }
          .opacity(board.state.isFresh ? 1 : 0.6)
          .refreshable { await board.refresh() }
        }
      }
      .navigationTitle("Factory")
      .navigationDestination(for: ItemID.self) { id in
        if let item = board.state.value?.item(id) {
          List {
            if let note = board.state.staleNote { Label(note, systemImage: "clock.badge.exclamationmark") }
            let status = item.status(in: board.state)
            Text(status.now)
            Text("Next: \(status.next)").foregroundStyle(.secondary)
            if let command = status.recoveryCommand { Text(verbatim: command).textSelection(.enabled) }
          }
          .navigationTitle(item.ticket.rawValue)
        }
      }
    }
    // Nothing is asked while nobody can see the app.
    .task(id: phase == .background) { if phase != .background { await board.run() } }
  }
}
