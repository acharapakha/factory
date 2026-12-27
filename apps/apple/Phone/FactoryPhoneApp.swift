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
    @State private var standIn = Scenario.fromLaunch.map { FactoryDesk(StandInSource($0)) }
  #endif

  var body: some Scene {
    WindowGroup {
      FactoryThemeRoot(appearance: appearance) {
        #if DEBUG
          if CommandLine.arguments.contains("-runTests") {
            Color.clear.task {
              let passed = await PhoneBehaviorTests.runAll()
              // The program that started the app passes its lines on. The last ones were missing once on a busy machine.
              try? await Task.sleep(for: .seconds(2))
              exit(passed ? 0 : 1)
            }
          } else if CommandLine.arguments.contains("-recordPhone") {
            PhoneBehaviorTests.RecordedRoot(appearance: appearance)
          } else {
            screens
          }
        #else
          screens
        #endif
      }
      .onChange(of: appearance.themeID) { PhoneLaunchOptions.keep(appearance.themeID) }
    }
  }

  @ViewBuilder private var screens: some View {
    #if DEBUG
      if let standIn { PhoneRootView(desk: standIn, appearance: appearance) }
      else { real }
    #else
      real
    #endif
  }

  private var real: some View {
    FactoryGate(session) { desk in
      PhoneRootView(desk: desk, appearance: appearance).id(ObjectIdentifier(desk))
    }
  }
}

enum PhoneLaunchOptions {
  static func keep(_ theme: FactoryThemeID) { UserDefaults.standard.set(theme.rawValue, forKey: "theme") }

  static func initialAppearance() -> FactoryAppearance {
    let defaults = UserDefaults.standard
    let themeID = defaults.string(forKey: "theme").flatMap(FactoryThemeID.parse) ?? .solarizedDark
    #if DEBUG
      let textSize = defaults.string(forKey: "textSize").flatMap(parseDynamicType)
      return FactoryAppearance(themeID: themeID, dynamicTypeSizeOverride: textSize)
    #else
      return FactoryAppearance(themeID: themeID)
    #endif
  }

  #if DEBUG
    static func allowsAutomation(for source: some FactorySource, scenario: Scenario? = Scenario.fromLaunch) -> Bool {
      scenario != nil && source is StandInSource
    }
    static func initialOpen(for source: some FactorySource) -> String? {
      allowsAutomation(for: source) ? UserDefaults.standard.string(forKey: "open") : nil
    }
    private static func parseDynamicType(_ raw: String) -> DynamicTypeSize? {
      switch raw.lowercased() {
      case "accessibility5", "ax5": .accessibility5
      case "accessibility3", "ax3": .accessibility3
      case "xxlarge", "xxl": .xxLarge
      case "large", "default": .large
      default: nil
      }
    }
  #endif
}

@Observable final class PhoneNavigation {
  var selectedTab: PhoneTab = .needsYou
  private var paths: [PhoneTab: [PhoneRoute]] = [:]

  // A page under another page is still open. Only a pop closes it.
  func path(_ tab: PhoneTab, desk: FactoryDesk) -> Binding<[PhoneRoute]> {
    Binding(get: { self.paths[tab] ?? [] }, set: { next in
      let old = self.paths[tab] ?? []
      guard old != next else { return }
      let shared = zip(old, next).prefix(while: ==).count
      for subject in old.dropFirst(shared) { desk.close(subject) }
      self.paths[tab] = Array(next.prefix(shared)) + next.dropFirst(shared).prefix { desk.open($0) }
    })
  }
}

struct PhoneRootView: View {
  @Environment(\.scenePhase) private var phase
  let desk: FactoryDesk
  let appearance: FactoryAppearance
  @State var navigation = PhoneNavigation()
  #if DEBUG
    @State private var didOpenLaunchRoute = false
  #endif

  var body: some View {
    let isBackground = phase == .background
    @Bindable var navigation = navigation
    let needsYouPath = navigation.path(.needsYou, desk: desk)
    let boardPath = navigation.path(.board, desk: desk)
    let runsQueue = !isBackground && (navigation.selectedTab == .board || needsYouPath.wrappedValue.contains {
      if case .ticket = $0 { true } else { false }
    })
    TabView(selection: $navigation.selectedTab) {
      Tab("Needs you", systemImage: "tray.full", value: PhoneTab.needsYou) {
        NavigationStack(path: needsYouPath) {
          NeedsYouScreen(desk: desk, appearance: appearance)
            .navigationDestination(for: PhoneRoute.self) { PhoneDestination(route: $0, desk: desk) }
        }
      }.badge(NeedsYouSummary.from(desk.board.state)?.badgeCount ?? 0)

      Tab("Board", systemImage: "rectangle.split.3x1", value: PhoneTab.board) {
        NavigationStack(path: boardPath) {
          BoardScreen(queue: desk.queue, board: desk.board, appearance: appearance, path: boardPath)
            .navigationDestination(for: PhoneRoute.self) { PhoneDestination(route: $0, desk: desk) }
        }
      }
    }
    .environment(desk)
    .task(id: isBackground) { if !isBackground { await desk.run() } }
    .onChange(of: desk.confirmationStatus) { desk.checkConfirmation() }
    .sheet(item: Binding(get: { desk.confirmation }, set: { if $0 == nil && desk.confirmation != nil { desk.goBack() } })) { active in
      FactoryThemeRoot(appearance: appearance) {
        ConfirmationSheet(desk: desk, id: active.id).id(active.id)
      }.presentationBackground(appearance.theme.background)
    }
    .alert("Confirmation closed", isPresented: Binding(get: { desk.note != nil }, set: { if !$0 { desk.goBack() } })) {
      Button("OK") { desk.goBack() }
    } message: { Text(verbatim: desk.note ?? "") }
    .task(id: runsQueue) { guard runsQueue else { return }; await desk.queue.run() }
    #if DEBUG
      .onChange(of: desk.board.state.value) { applyLaunchRouteIfNeeded() }
      .onChange(of: desk.queue.state.value) { applyLaunchRouteIfNeeded() }
      .onAppear {
        if let open = PhoneLaunchOptions.initialOpen(for: desk.source), open == "board" || open.hasPrefix("ticket:") {
          navigation.selectedTab = .board
          if open == "board" { didOpenLaunchRoute = true }
        }
      }
    #endif
  }

  #if DEBUG
    private func applyLaunchRouteIfNeeded() {
      guard !didOpenLaunchRoute, let open = PhoneLaunchOptions.initialOpen(for: desk.source) else { return }
      if open == "board" {
        navigation.selectedTab = .board; didOpenLaunchRoute = true
      } else if open.hasPrefix("ticket:"), let tickets = desk.queue.state.value?.answer?.tickets {
        let key = TicketKey(String(open.dropFirst(7)))
        if tickets.contains(where: { $0.key == key }) {
          navigation.selectedTab = .board; navigation.path(.board, desk: desk).wrappedValue = [.ticket(key)]; didOpenLaunchRoute = true
        }
      } else if let shown = desk.board.state.value {
        if open.hasPrefix("item:") {
          navigation.path(.needsYou, desk: desk).wrappedValue = [.item(ItemID(String(open.dropFirst(5))))]; didOpenLaunchRoute = true
        } else if open.hasPrefix("approval:") {
          let id = ApprovalID(String(open.dropFirst(9)))
          if shown.approvals.contains(where: { $0.id == id }) {
            navigation.path(.needsYou, desk: desk).wrappedValue = [.approval(id)]; didOpenLaunchRoute = true
          }
        }
      }
    }
  #endif
}

/// A pop closes the page on the desk before the navigation animation finishes.
struct PhoneDestination: View {
  let route: PhoneRoute
  let desk: FactoryDesk
  @State private var command: CommandController?
  @State private var approval: ApprovalController?

  init(route: PhoneRoute, desk: FactoryDesk) {
    self.route = route
    self.desk = desk
    _command = State(initialValue: desk.command(route))
    if case .approval(let id) = route { _approval = State(initialValue: desk.approval(id)) }
  }

  var body: some View {
    Group {
      switch route {
      case .item(let id):
        if let command { ItemDetailScreen(itemID: id, desk: desk, command: command) }
      case .approval(let id):
        if let shown = desk.approval(id) ?? approval {
          ApprovalScreen(approval: shown, desk: desk).id(ObjectIdentifier(shown))
        }
      case .ticket(let key):
        if let command { TicketDetailView(ticketKey: key, desk: desk, command: command) }
      }
    }
    .toolbar { OutstandingMenu(desk: desk, current: route) }
  }
}
