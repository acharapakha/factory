import FactoryModel
import FactoryStandIn
import FactoryTheme
import SwiftUI

@main
struct FactoryPhoneApp: App {
  private let source: any FactorySource = StandInSource(.fromLaunch)
  @State private var appearance = PhoneLaunchOptions.initialAppearance()

  var body: some Scene {
    WindowGroup {
      FactoryThemeRoot(appearance: appearance) {
        PhoneRootView(source: source, appearance: appearance)
      }
      #if DEBUG
        .task {
          if CommandLine.arguments.contains("-runTests") {
            exit(await PhoneBehaviorTests.runAll() ? 0 : 1)
          }
        }
      #endif
    }
  }
}

enum PhoneLaunchOptions {
  static func initialAppearance() -> FactoryAppearance {
    #if DEBUG
      let themeID = UserDefaults.standard.string(forKey: "theme").flatMap(FactoryThemeID.parse) ?? .solarizedDark
      return FactoryAppearance(themeID: themeID)
    #else
      return FactoryAppearance(themeID: .solarizedDark)
    #endif
  }
}

struct PhoneRootView: View {
  @Environment(\.scenePhase) private var phase
  let source: any FactorySource
  let appearance: FactoryAppearance

  @State private var board: ScreenController<Board>
  @State private var queue: ScreenController<TicketQueue>
  @State private var selectedTab: PhoneTab = .needsYou
  @State private var needsYouPath: [PhoneRoute] = []
  @State private var boardPath: [PhoneRoute] = []

  init(source: any FactorySource, appearance: FactoryAppearance) {
    self.source = source; self.appearance = appearance
    _board = State(initialValue: .board(source))
    _queue = State(initialValue: .queue(source))
  }

  var body: some View {
    TabView(selection: $selectedTab) {
      Tab("Needs you", systemImage: "tray.full", value: PhoneTab.needsYou) {
        NavigationStack(path: $needsYouPath) {
          NeedsYouScreen(board: board, appearance: appearance)
            .navigationDestination(for: PhoneRoute.self) { destination($0) }
        }
      }.badge(NeedsYouSummary.from(board.state)?.badgeCount ?? 0)

      Tab("Board", systemImage: "rectangle.split.3x1", value: PhoneTab.board) {
        NavigationStack(path: $boardPath) {
          BoardScreen(queue: queue, board: board, appearance: appearance)
            .navigationDestination(for: PhoneRoute.self) { destination($0) }
        }
      }
    }
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let b: Void = board.run(); async let q: Void = queue.run(); _ = await (b, q)
    }
  }

  @ViewBuilder
  private func destination(_ route: PhoneRoute) -> some View {
    switch route {
    case .item(let id): ItemDetailScreen(itemID: id, board: board, source: source, appearance: appearance)
    case .approval(let summary): ApprovalScreen(summary: summary, source: source, appearance: appearance)
    case .ticket(let ticket): TicketDetailView(ticket: ticket)
    }
  }
}
