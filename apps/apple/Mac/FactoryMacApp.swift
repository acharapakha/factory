import FactoryAPI
import FactoryEntry
import FactoryModel
import FactoryTheme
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
  @AppStorage("theme") private var theme = FactoryThemeID.solarizedDark
  @AppStorage("textSize") private var textSize = 0

  /// The Mac has no text size of its own for apps, so the View menu offers one.
  private static let sizes = DynamicTypeSize.allCases.filter { $0 >= .large }

  var body: some Scene {
    Window("Factory", id: "desk") {
      screens
        .environment(\.dynamicTypeSize, Self.sizes[min(max(textSize, 0), Self.sizes.count - 1)])
        .factoryTheme(FactoryTheme(id: theme))
        .frame(minWidth: 760, minHeight: 520)
    }
    .defaultSize(width: 1_180, height: 780)
    .commands {
      DeskCommands()
      CommandGroup(before: .toolbar) {
        Picker("Theme", selection: $theme) {
          ForEach(FactoryThemeID.allCases) { Text($0.displayName).tag($0) }
        }
        Button("Bigger Text") { textSize += 1 }.keyboardShortcut("+").disabled(textSize >= Self.sizes.count - 1)
        Button("Smaller Text") { textSize -= 1 }.keyboardShortcut("-").disabled(textSize <= 0)
        Divider()
      }
    }
  }

  /// The only place that knows which factory the screens show.
  @ViewBuilder private var screens: some View {
    #if DEBUG
      if let standIn { DeskWindow(source: standIn) } else { real }
    #else
      real
    #endif
  }
  private var real: some View {
    FactoryGate(session) { DeskWindow(source: $0) }
  }
}

/// The screens of one source. Whoever signs in anew gets a new desk, on which nothing of the old one lies.
struct DeskWindow: View {
  @State private var desk: Desk
  init(source: any FactorySource) { _desk = State(initialValue: Desk(source)) }
  var body: some View { DeskView(desk: desk) }
}

/// The menu entries for the desk in front. Before the owner is signed in there is none.
private struct DeskCommands: Commands {
  @FocusedValue(Desk.self) private var desk
  var body: some Commands {
    CommandGroup(before: .toolbar) {
      Group {
        Button("Needs You") { desk?.page = .needsYou }.keyboardShortcut("1")
        Button("Board") { desk?.page = .board }.keyboardShortcut("2")
        Button("Ask Again") { Task { await desk?.refresh() } }.keyboardShortcut("r")
      }
      .disabled(desk == nil)
      Divider()
    }
  }
}
