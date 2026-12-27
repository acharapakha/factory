import FactoryAPI
import FactoryEntry
import FactoryModel
import FactoryTheme
import SwiftUI

#if DEBUG
  import FactoryStandIn
#endif

@main
struct FactoryPhoneApp: App {
  /// One for the whole app: windows with sessions of their own could send the same thing twice.
  @State private var session = FactorySession(service: "com.example.factory.phone")
  @State private var appearance = PhoneLaunchOptions.initialAppearance()
  #if DEBUG
    /// The made-up factory, only in debug builds when started with `-scenario <name>`.
    private let standIn = Scenario.fromLaunch.map { StandInSource($0) }
  #endif

  var body: some Scene {
    WindowGroup {
      FactoryThemeRoot(appearance: appearance) {
        #if DEBUG
          if CommandLine.arguments.contains("-runTests") {
            Color.clear.task { exit(await PhoneBehaviorTests.runAll() ? 0 : 1) }
          } else {
            screens
          }
        #else
          screens
        #endif
      }
    }
  }

  @ViewBuilder private var screens: some View {
    #if DEBUG
      if let standIn { PhoneRootView(source: standIn, appearance: appearance) }
      else { real }
    #else
      real
    #endif
  }

  private var real: some View {
    FactoryGate(session) { source in
      PhoneRootView(source: source, appearance: appearance)
    }
  }
}

enum PhoneLaunchOptions {
  static func initialAppearance() -> FactoryAppearance {
    #if DEBUG
      let defaults = UserDefaults.standard
      let themeID = defaults.string(forKey: "theme").flatMap(FactoryThemeID.parse) ?? .solarizedDark
      let textSize = defaults.string(forKey: "textSize").flatMap(parseDynamicType)
      return FactoryAppearance(themeID: themeID, dynamicTypeSizeOverride: textSize)
    #else
      return FactoryAppearance(themeID: .solarizedDark)
    #endif
  }

  #if DEBUG
    static func allowsAutomation(for source: any FactorySource, scenario: Scenario? = Scenario.fromLaunch) -> Bool {
      scenario != nil && source is StandInSource
    }
    static func initialOpen(for source: any FactorySource) -> String? {
      allowsAutomation(for: source) ? UserDefaults.standard.string(forKey: "open") : nil
    }
    private static func parseDynamicType(_ raw: String) -> DynamicTypeSize? {
      switch raw.lowercased() {
      case "accessibility5", "ax5": .accessibility5
      case "accessibility3", "ax3": .accessibility3
      case "large", "default": .large
      default: nil
      }
    }
  #endif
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
  #if DEBUG
    @State private var didOpenLaunchRoute = false
  #endif

  init(source: any FactorySource, appearance: FactoryAppearance) {
    self.source = source; self.appearance = appearance
    _board = State(initialValue: .board(source))
    _queue = State(initialValue: .queue(source))
  }

  static func shouldRunQueue(isBackground: Bool, selectedTab: PhoneTab, needsYouPath: [PhoneRoute]) -> Bool {
    guard !isBackground else { return false }
    if selectedTab == .board { return true }
    return needsYouPath.contains { if case .ticket = $0 { true } else { false } }
  }

  var body: some View {
    let isBackground = phase == .background
    let runsQueue = Self.shouldRunQueue(isBackground: isBackground, selectedTab: selectedTab, needsYouPath: needsYouPath)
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
    .task(id: isBackground) { guard !isBackground else { return }; await board.run() }
    .task(id: runsQueue) { guard runsQueue else { return }; await queue.run() }
    #if DEBUG
      .onChange(of: board.state.value) { applyLaunchRouteIfNeeded() }
      .onChange(of: queue.state.value) { applyLaunchRouteIfNeeded() }
      .onAppear {
        if let open = PhoneLaunchOptions.initialOpen(for: source), open == "board" || open.hasPrefix("ticket:") {
          selectedTab = .board
          if open == "board" { didOpenLaunchRoute = true }
        }
      }
    #endif
  }

  @ViewBuilder
  private func destination(_ route: PhoneRoute) -> some View {
    switch route {
    case .item(let id):
      ItemDetailScreen(itemID: id, board: board, queue: queue, source: source, appearance: appearance)
    case .approval(let summary):
      ApprovalScreen(summary: summary, board: board, source: source, appearance: appearance)
    case .ticket(let ticket):
      TicketDetailView(initialTicket: ticket, board: board, queue: queue, source: source, appearance: appearance)
    }
  }

  #if DEBUG
    private func applyLaunchRouteIfNeeded() {
      guard !didOpenLaunchRoute, let open = PhoneLaunchOptions.initialOpen(for: source) else { return }
      if open == "board" {
        selectedTab = .board; didOpenLaunchRoute = true
      } else if open.hasPrefix("ticket:"), let tickets = queue.state.value?.answer?.tickets {
        let key = TicketKey(String(open.dropFirst(7)))
        if let ticket = tickets.first(where: { $0.key == key }) {
          selectedTab = .board; boardPath = [.ticket(ticket)]; didOpenLaunchRoute = true
        }
      } else if let shown = board.state.value {
        if open.hasPrefix("item:") {
          needsYouPath = [.item(ItemID(String(open.dropFirst(5))))]; didOpenLaunchRoute = true
        } else if open.hasPrefix("approval:") {
          let id = ApprovalID(String(open.dropFirst(9)))
          if let summary = shown.approvals.first(where: { $0.id == id }) {
            needsYouPath = [.approval(summary)]; didOpenLaunchRoute = true
          }
        }
      }
    }
  #endif
}
