import FactoryModel
import FactoryStandIn
import FactoryTheme
import SwiftUI

@main
struct FactoryMacApp: App {
  /// The only place that knows which factory the screens show.
  @State private var desk = Desk(StandInSource(.fromLaunch))
  @AppStorage("theme") private var theme = FactoryThemeID.solarizedDark
  @AppStorage("textSize") private var textSize = 0

  /// The Mac has no text size of its own for apps, so the View menu offers one.
  private static let sizes = DynamicTypeSize.allCases.filter { $0 >= .large }

  var body: some Scene {
    Window("Factory", id: "desk") {
      DeskView(desk: desk)
        .environment(\.dynamicTypeSize, Self.sizes[min(max(textSize, 0), Self.sizes.count - 1)])
        .factoryTheme(FactoryTheme(id: theme))
        .frame(minWidth: 760, minHeight: 520)
    }
    .defaultSize(width: 1_180, height: 780)
    .commands {
      CommandGroup(before: .toolbar) {
        Button("Needs You") { desk.page = .needsYou }.keyboardShortcut("1")
        Button("Board") { desk.page = .board }.keyboardShortcut("2")
        Button("Ask Again") { desk.refresh() }.keyboardShortcut("r")
        Divider()
        Picker("Theme", selection: $theme) {
          ForEach(FactoryThemeID.allCases) { Text($0.displayName).tag($0) }
        }
        Button("Bigger Text") { textSize += 1 }.keyboardShortcut("+").disabled(textSize >= Self.sizes.count - 1)
        Button("Smaller Text") { textSize -= 1 }.keyboardShortcut("-").disabled(textSize <= 0)
        Divider()
      }
    }
  }
}
