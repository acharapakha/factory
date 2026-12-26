#if SCREEN_TESTS
  import AppKit
  import FactoryStandIn
  import FactoryTheme
  import SwiftUI
  import Testing

  @testable import FactoryMac

  nonisolated private let folder = ProcessInfo.processInfo.environment["FACTORY_PICTURES"]

  /// Draws screens into the folder that FACTORY_PICTURES names, to be looked at. The window is never put on the screen
  /// and takes no focus.
  @MainActor @Suite(.serialized, .enabled(if: folder != nil)) struct Pictures {
    enum Shown: String, CaseIterable { case start, critical, harmless, item, board }

    @Test(arguments: Scenario.allCases) func everyScenario(_ scenario: Scenario) async throws {
      try await draw(scenario, .critical)
      if [.everyday, .empty, .many, .offline, .goesOffline, .inboxUnknown].contains(scenario) {
        try await draw(scenario, .board)
      }
    }
    @Test(arguments: Shown.allCases) func bothThemesAndLargeText(_ shown: Shown) async throws {
      // The harmless request is drawn whole, down to its change.
      let size = CGSize(width: 1_180, height: shown == .harmless ? 2_600 : 1_000)
      try await draw(.everyday, shown, size: size)
      try await draw(.everyday, shown, theme: .paper, size: size)
      try await draw(.everyday, shown, text: .accessibility5)
      try await draw(.everyday, shown, theme: .paper, text: .accessibility5, size: CGSize(width: 760, height: 520))
    }
    @Test(arguments: [AnswerBar.Step.approving, .rejecting], [DynamicTypeSize.large, .accessibility5])
    func confirming(_ step: AnswerBar.Step, _ text: DynamicTypeSize) async throws {
      let desk = Desk(StandInSource(.code, pace: 0.2))
      await desk.board.refresh()
      desk.open(.approval("approval-41"))
      let decision = try #require(desk.decision("approval-41"))
      await decision.controller.card.refresh()
      await decision.controller.prepare()
      let bar = AnswerBar(desk: desk, decision: decision, step: step)
      try await save(bar, "confirm-\(step)-\(text)", .solarizedDark, text, CGSize(width: 800, height: 420))
    }

    private func draw(
      _ scenario: Scenario, _ shown: Shown, theme: FactoryTheme = .solarizedDark, text: DynamicTypeSize = .large,
      size: CGSize = CGSize(width: 1_180, height: 1_000)
    ) async throws {
      let desk = Desk(
        StandInSource(
          scenario, pace: scenario == .slow ? 10 : [.answerLost, .accepted].contains(scenario) ? 0.4 : 0.05))
      if scenario != .slow { await desk.board.refresh() }
      switch shown {
      case .start: break
      case .critical: desk.open(.approval("approval-41"))
      case .harmless: desk.open(.approval("approval-42"))
      case .item: desk.open(.item("item-38"))
      case .board: desk.page = .board
      }
      if let decision = desk.decision("approval-41"), [.answerLost, .accepted, .refused].contains(scenario) {
        await decision.controller.card.refresh()
        await decision.controller.prepare()
        await decision.controller.approve()
      }
      try await save(DeskView(desk: desk), "\(scenario)-\(shown)-\(theme.id)-\(text)", theme, text, size)
    }

    private func save(
      _ view: some View, _ name: String, _ theme: FactoryTheme, _ text: DynamicTypeSize, _ size: CGSize
    ) async throws {
      let host = NSHostingView(rootView: view.environment(\.dynamicTypeSize, text).factoryTheme(theme))
      host.sizingOptions = [.minSize]
      let window = NSWindow(
        contentRect: CGRect(origin: .zero, size: size), styleMask: [.titled], backing: .buffered, defer: false)
      window.isReleasedWhenClosed = false
      window.appearance = NSAppearance(named: theme.colorScheme == .dark ? .darkAqua : .aqua)
      window.contentView = host
      window.setContentSize(size)
      try await Task.sleep(for: .milliseconds(900))
      let frame = try #require(host.superview)
      let bitmap = try #require(frame.bitmapImageRepForCachingDisplay(in: frame.bounds))
      frame.cacheDisplay(in: frame.bounds, to: bitmap)
      let file = URL(filePath: try #require(folder)).appending(path: "\(name).png")
      try #require(bitmap.representation(using: .png, properties: [:])).write(to: file)
      window.close()
    }
  }
#endif
