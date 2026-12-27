#if SCREEN_TESTS
  import AppKit
  import FactoryEntry
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import SwiftUI
  import Testing

  @testable import FactoryAPI
  @testable import FactoryMacScreens

  nonisolated private let folder = ProcessInfo.processInfo.environment["FACTORY_PICTURES"]
  nonisolated private let root = ProcessInfo.processInfo.environment["FACTORY_TEST_ROOT"]

  /// Draws screens into the folder that FACTORY_PICTURES names, to be looked at. The window is never put on the screen
  /// and takes no focus.
  @MainActor @Suite(.serialized, .enabled(if: folder != nil)) struct Pictures {
    enum Shown: String, CaseIterable { case start, critical, harmless, item, ticket, board }

    @Test(arguments: Scenario.allCases) func everyScenario(_ scenario: Scenario) async throws {
      try await draw(scenario, .critical)
      if [.everyday, .empty, .many, .offline, .goesOffline, .inboxUnknown].contains(scenario) {
        try await draw(scenario, .board)
      }
    }
    @Test(arguments: Shown.allCases) func bothThemesAndLargeText(_ shown: Shown) async throws {
      try await draw(.everyday, shown)
      try await draw(.everyday, shown, theme: .paper)
      try await draw(.everyday, shown, text: .accessibility5)
      try await draw(.everyday, shown, theme: .paper, text: .accessibility5, size: CGSize(width: 760, height: 520))
    }
    /// The board where it has to choose between columns and a list, with a card chosen.
    @Test(arguments: [900, 1_200, 1_700], [FactoryTheme.solarizedDark, .paper])
    func boardWidths(_ width: Int, _ theme: FactoryTheme) async throws {
      for scenario in [Scenario.everyday, .many, .nothingOpen] {
        let desk = Desk(FactoryDesk(StandInSource(scenario, pace: 0.05)))
        await desk.board.refresh()
        await desk.queue.refresh()
        desk.page = .board
        if scenario == .everyday { desk.boardPlace.model.choose("LIB-40") }
        try await save(
          DeskView(desk: desk), "board-\(width)-\(scenario)-\(theme.id)", theme, .large,
          CGSize(width: width, height: 900))
      }
    }
    /// Each page in the middle of a command: chosen, sent and at its end.
    @Test(arguments: FactoryCommand.Kind.allCases, [FactoryTheme.solarizedDark, .paper])
    func confirming(_ kind: FactoryCommand.Kind, _ theme: FactoryTheme) async throws {
      for text in [DynamicTypeSize.large, .accessibility5] {
        let desk = Desk(
          FactoryDesk(StandInSource(kind == .approve ? .code : kind == .start ? .nothingOpen : .everyday, pace: 0.2)))
        await desk.board.refresh()
        await desk.queue.refresh()
        let board = try #require(desk.board.state.value)
        let place: Desk.Place =
          switch kind {
          case .approve, .reject, .withdraw: .approval("approval-41")
          case .resume, .cancel: .item(try #require(board.items.first { $0.status.offers.contains(.resume) }).id)
          case .start: .ticket(try #require(desk.queue.state.value?.answer?.tickets.first(where: board.canStart)).key)
          }
        desk.open(place)
        let approval = desk.core.approval("approval-41")
        await approval?.card.refresh()
        if kind == .withdraw {
          try await say(.approve, at: place, desk)
          await desk.core.command(place)?.dismiss()
          await approval?.card.refresh()
        }
        let name = "\(kind)-\(theme.id)-\(text)"
        if text == .large {
          try await save(DeskView(desk: desk), "before-\(name)", theme, text, CGSize(width: 1_180, height: 900))
        }
        desk.core.confirm(.command(kind), about: place)
        try await save(DeskView(desk: desk), "confirm-\(name)", theme, text, CGSize(width: 1_180, height: 900))
        guard text == .large else { continue }
        await desk.core.carryOut(
          try #require(desk.core.confirmation?.id), kind == .approve ? "123456" : "No longer needed")
        try await save(DeskView(desk: desk), "after-\(name)", theme, text, CGSize(width: 1_180, height: 900))
      }
    }

    /// Something was sent, no answer came, and the owner is about to stop asking.
    @Test(arguments: [FactoryTheme.solarizedDark, .paper]) func givingUp(_ theme: FactoryTheme) async throws {
      let desk = Desk(FactoryDesk(StandInSource(.answerLost)))
      await desk.board.refresh()
      desk.open(.item("item-38"))
      desk.core.confirm(.command(.cancel), about: .item("item-38"))
      await desk.core.carryOut(try #require(desk.core.confirmation?.id))
      desk.core.confirm(.giveUp, about: .item("item-38"))
      try await save(
        DeskView(desk: desk), "confirm-giveUp-\(theme.id)", theme, .large, CGSize(width: 1_180, height: 900))
    }
    /// The factory is out of reach while an approval waits for its confirmation.
    @Test(arguments: [FactoryTheme.solarizedDark, .paper]) func confirmingOffline(_ theme: FactoryTheme) async throws {
      let desk = Desk(FactoryDesk(StandInSource(.goesOffline)))
      await desk.board.refresh()
      let place = Desk.Place.approval("approval-41")
      desk.open(place)
      let decision = try #require(desk.core.approval("approval-41"))
      await decision.card.refresh()
      desk.core.confirm(.command(.approve), about: place)
      for _ in 0..<500 where desk.board.state.isFresh {
        try await Task.sleep(for: .milliseconds(20))
        await desk.board.refresh()
      }
      try await save(
        DeskView(desk: desk), "confirm-offline-\(theme.id)", theme, .large, CGSize(width: 1_180, height: 900))
    }
    private func say(_ kind: FactoryCommand.Kind, at place: Desk.Place, _ desk: Desk) async throws {
      desk.core.confirm(.command(kind), about: place)
      for _ in 0..<300 where kind == .approve && desk.core.confirmation?.readiness == .asking {
        try await Task.sleep(for: .milliseconds(10))
      }
      let id = try #require(desk.core.confirmation?.id)
      desk.core.hasShownAll(id)
      await desk.core.carryOut(id)
    }

    /// The pages before the screens, with a login store and settings that end with the test.
    @Test(arguments: [FactoryTheme.solarizedDark, .paper]) func theGate(_ theme: FactoryTheme) async throws {
      let settings = try #require(UserDefaults(suiteName: "pictures-\(UUID().uuidString)"))
      let session = FactorySession(logins: NoLogins(), settings: settings, folder: .temporaryDirectory)
      let gate = FactoryGate(session) { DeskWindow($0) }
      let size = CGSize(width: 1_180, height: 780)
      try await save(gate, "gate-start-\(theme.id)", theme, .large, size)
      await session.signIn(address: "http://127.0.0.1:9", login: "made-up")
      try await save(gate, "gate-problem-\(theme.id)", theme, .large, size)
      try await save(gate, "gate-problem-\(theme.id)-large", theme, .accessibility5, size)
    }
    /// The repository's own development API, which `FACTORY_TEST_ROOT` names the checkout of: from the sign-in to the end
    /// of a decision, over HTTP. Its login is fixed and made up.
    @Test(.enabled(if: root != nil)) func theAppDecidesAtADevelopmentFactory() async throws {
      let (process, output) = (Process(), Pipe())
      process.executableURL = URL(filePath: "/bin/bash")
      process.arguments = ["apps/api/tests/stand-in/start.sh"]
      process.currentDirectoryURL = URL(filePath: try #require(root))
      process.standardOutput = output
      try process.run()
      defer { process.terminate() }
      var line: String?
      for try await first in output.fileHandleForReading.bytes.lines {
        line = first
        break
      }
      let address = String(try #require(line).dropFirst("API ".count))

      let settings = try #require(UserDefaults(suiteName: "pictures-\(UUID().uuidString)"))
      let folder = URL.temporaryDirectory.appending(path: "commands-\(UUID().uuidString)", directoryHint: .isDirectory)
      let session = FactorySession(logins: NoLogins(), settings: settings, folder: folder)
      await session.signIn(address: address, login: "synthetic-alice")
      guard case .open(let source) = session.state else {
        Issue.record("\(session.state)")
        return
      }
      let size = CGSize(width: 1_180, height: 900)
      try await save(FactoryGate(session) { DeskWindow($0) }, "gate-open", .solarizedDark, .large, size)

      let desk = Desk(source)
      await desk.board.refresh()
      let place = Desk.Place.approval("appr-2")
      desk.open(place)
      let decision = try #require(desk.core.approval("appr-2"))
      await decision.card.refresh()
      try await save(DeskView(desk: desk).environment(session), "real-before", .solarizedDark, .large, size)
      try await say(.approve, at: place, desk)
      #expect(desk.answer(place)?.title == "You approved this")
      #expect(desk.board.state.value?.approvals.contains { $0.id == "appr-2" } == false)
      try await save(DeskView(desk: desk).environment(session), "real-after", .solarizedDark, .large, size)
      desk.page = .board
      try await save(DeskView(desk: desk).environment(session), "real-board", .solarizedDark, .large, size)
      #expect(await session.signOut())
    }
    private func draw(
      _ scenario: Scenario, _ shown: Shown, theme: FactoryTheme = .solarizedDark, text: DynamicTypeSize = .large,
      size: CGSize = CGSize(width: 1_180, height: 1_000)
    ) async throws {
      let desk = Desk(
        FactoryDesk(
          StandInSource(
            scenario, pace: scenario == .slow ? 10 : [.answerLost, .accepted].contains(scenario) ? 0.4 : 0.05)))
      if scenario != .slow { await desk.board.refresh() }
      switch shown {
      case .start: break
      case .critical: desk.open(.approval("approval-41"))
      case .harmless: desk.open(.approval("approval-42"))
      case .item: desk.open(.item("item-38"))
      case .ticket:
        await desk.queue.refresh()
        desk.open(.ticket("LIB-45"))
      case .board: desk.page = .board
      }
      if let decision = desk.core.approval("approval-41"), [.answerLost, .accepted, .refused].contains(scenario) {
        await decision.card.refresh()
        try await say(.approve, at: .approval("approval-41"), desk)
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
