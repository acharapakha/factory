import FactoryAPI
import FactoryEntry
import FactoryModel
import SwiftUI

#if DEBUG
  import FactoryStandIn
#endif

@main
struct FactoryMacApp: App {
  /// One for the whole app: windows with sessions of their own could send the same thing twice.
  @State private var session = FactorySession(service: "com.example.factory.mac")
  #if DEBUG
    /// The made-up factory, when the app is started with `-scenario <name>`.
    private let standIn = Scenario.fromLaunch.map { StandInSource($0) }
  #endif

  var body: some Scene {
    WindowGroup { screens }
      .defaultSize(width: 900, height: 600)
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

/// The first screen, to build on. It shows the list and lets one item be chosen.
struct BoardScreen: View {
  @State private var board: ScreenController<Board>
  @State private var chosen: ItemID?

  init(source: any FactorySource) {
    _board = State(initialValue: .board(source))
  }

  var body: some View {
    NavigationSplitView {
      switch board.state {
      case .loading: ProgressView("Asking the factory")
      case .failed(let problem):
        ContentUnavailableView("No answer", systemImage: "wifi.slash", description: Text(problem.text))
      case .fresh(let shown, _), .stale(let shown, _, _):
        List(shown.items, selection: $chosen) { item in
          VStack(alignment: .leading) {
            Text("\(item.status.attention.mark) \(item.ticket.rawValue)").font(.headline)
            Text(item.title ?? "No title").lineLimit(2)
          }
        }
        .opacity(board.state.isFresh ? 1 : 0.6)
      }
      SignOutButton().padding(8)
    } detail: {
      if let item = board.state.value?.item(chosen) {
        VStack(alignment: .leading, spacing: 12) {
          Text(item.title ?? "No title").font(.title2)
          if let note = board.state.staleNote { Label(note, systemImage: "clock.badge.exclamationmark") }
          let status = item.status(in: board.state)
          Text(status.now)
          Text("Next: \(status.next)").foregroundStyle(.secondary)
        }
        .padding()
        .frame(maxWidth: 640, maxHeight: .infinity, alignment: .topLeading)
      } else {
        ContentUnavailableView("Choose an item", systemImage: "list.bullet")
      }
    }
    .task { await board.run() }
  }
}
