import FactoryAPI
import FactoryEntry
import FactoryModel
import SwiftUI

#if DEBUG
  import FactoryStandIn
#endif

@main
struct FactoryPhoneApp: App {
  /// One for the whole app: windows with sessions of their own could send the same thing twice.
  @State private var session = FactorySession(service: "com.example.factory.phone")
  #if DEBUG
    /// The made-up factory, when the app is started with `-scenario <name>`.
    private let standIn = Scenario.fromLaunch.map { StandInSource($0) }
  #endif

  var body: some Scene {
    WindowGroup { screens }
  }

  /// The only place that knows which factory the screens show.
  @ViewBuilder private var screens: some View {
    #if DEBUG
      if let standIn { BoardScreen(source: standIn) } else { real }
    #else
      real
    #endif
  }
  private var real: some View {
    FactoryGate(session) { BoardScreen(source: $0) }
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
      .toolbar { SignOutButton() }
      .navigationDestination(for: ItemID.self) { id in
        if let item = board.state.value?.item(id) {
          List {
            if let note = board.state.staleNote { Label(note, systemImage: "clock.badge.exclamationmark") }
            let status = item.status(in: board.state)
            Text(status.now)
            Text("Next: \(status.next)").foregroundStyle(.secondary)
          }
          .navigationTitle(item.ticket.rawValue)
        }
      }
    }
    // Nothing is asked while nobody can see the app.
    .task(id: phase == .background) { if phase != .background { await board.run() } }
  }
}
