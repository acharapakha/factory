// The app's target holds this folder too. Only the package next to it defines this.
#if SCREEN_TESTS
  import AppKit
  import FactoryEntry
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import Foundation
  import SwiftUI
  import Testing

  @testable import FactoryAPI
  @testable import FactoryMac

  /// The made-up factory, a hundred times faster.
  private func made(_ scenario: Scenario, pace: Double = 0.01) async -> Desk {
    await made(StandInSource(scenario, pace: pace))
  }
  private func made(_ source: any FactorySource) async -> Desk {
    let desk = Desk(source)
    await desk.board.refresh()
    return desk
  }
  /// Opens the critical request, which stands first.
  private func opened(_ desk: Desk) async throws -> Desk.Decision {
    let id = try #require(desk.board.state.value?.approvals.first?.id)
    desk.open(.approval(id))
    let decision = try #require(desk.decision(id))
    await decision.controller.card.refresh()
    return decision
  }

  /// The made-up factory, of which a test can take something away.
  private actor LimitedSource: FactorySource {
    nonisolated let inner: StandInSource
    nonisolated let kinds: Set<FactoryCommand.Kind>
    /// No command gets an answer, and there is never a receipt.
    nonisolated let isDeaf: Bool
    nonisolated let problem: SourceProblem?
    private(set) var sent = 0
    init(
      _ scenario: Scenario, takes kinds: Set<FactoryCommand.Kind> = Set(FactoryCommand.Kind.allCases),
      pace: Double = 0.01, isDeaf: Bool = false,
      problem: SourceProblem? = nil
    ) {
      inner = StandInSource(scenario, pace: pace)
      (self.kinds, self.isDeaf, self.problem) = (kinds, isDeaf, problem)
    }
    func board() async throws(SourceProblem) -> Board { try await inner.board() }
    func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard { try await inner.approval(id) }
    func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail { try await inner.detail(of: item) }
    func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue { try await inner.queue(refresh) }
    nonisolated func changes() -> AsyncStream<Void> { inner.changes() }
    nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { kinds.contains(kind) }
    func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion { .yes }
    func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
      sent += 1
      if isDeaf { throw AnswerLost() }
      return try await inner.send(command)
    }
    func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
      isDeaf ? nil : try await inner.outcome(of: command)
    }
    func unsettled() async throws(SourceProblem) -> [FactoryCommand] {
      if let problem { throw problem }
      return []
    }
    func forget(_ command: FactoryCommand) async -> Bool { true }
  }

  @Test func aLostAnswerIsNoSuccessAndBringsNoSecondOne() async throws {
    let desk = await made(.answerLost, pace: 0.1)
    let decision = try await opened(desk)
    await decision.controller.prepare()
    await decision.controller.approve()
    let answer = Answer(decision.controller)
    #expect(answer.tone == .attention)
    #expect(answer.offers == [.ask, .giveUp])

    // Whoever leaves and comes back finds the same answer, though the request is gone from the list.
    desk.leave()
    await desk.board.refresh()
    #expect(desk.sent.map(\.place) == [.approval(decision.summary.id)])
    desk.open(.approval(decision.summary.id))
    #expect(desk.decision(decision.summary.id) === decision)
  }

  @Test func anUnsettledAnswerSurvivesAChangedRequest() async throws {
    let desk = await made(LimitedSource(.changedWhileOpen, isDeaf: true))
    let decision = try await opened(desk)
    let id = decision.summary.id
    await decision.controller.prepare()
    await decision.controller.approve()
    try await Task.sleep(for: .milliseconds(300))
    await desk.board.refresh()
    #expect(desk.board.state.value?.approvals.first { $0.id == id }?.digest != decision.summary.digest)
    desk.open(.approval(id))
    #expect(desk.decision(id) === decision)
    #expect(Answer(decision.controller).offers == [.ask, .giveUp])

    // Only the owner ends the waiting, and then has to read what is asked now.
    await decision.controller.command.giveUp()
    #expect(Answer(decision.controller).offers == [.openAnew])
  }

  @Test func anOldRequestOffersNoAnswer() async throws {
    let decision = try await opened(await made(.goesOffline, pace: 0.3))
    #expect(Answer(decision.controller).offers == [.command(.approve), .command(.reject)])
    try await Task.sleep(for: .milliseconds(3_500))
    await decision.controller.card.refresh()
    #expect(Answer(decision.controller).offers.isEmpty)
  }

  @Test func aChangeThatCannotBeReadCannotBeApproved() async throws {
    let decision = try await opened(await made(.changeUnreadable))
    #expect(Answer(decision.controller).offers == [.command(.reject)])
  }

  @Test func aChangedRequestHasToBeOpenedAnew() async throws {
    let desk = await made(.changedWhileOpen)
    let decision = try await opened(desk)
    try await Task.sleep(for: .milliseconds(300))
    await decision.controller.card.refresh()
    #expect(Answer(decision.controller).offers == [.openAnew])
    await desk.openAnew(decision.summary.id)
    let next = try #require(desk.decision(decision.summary.id))
    await next.controller.card.refresh()
    #expect(Answer(next.controller).offers == [.command(.approve), .command(.reject)])
  }

  @Test func onlyAFreshAndCompleteAnswerSaysThatNobodyIsNeeded() async {
    let calm = await made(.nobodyNeeded).board.state
    #expect(headline(calm) == "Nobody is needed")
    var old = calm
    old.apply(.problem(.offline))
    #expect(headline(old) == "Nobody was needed")
    #expect(await !made(.inboxUnknown).board.state.value!.nobodyIsNeeded)
  }

  @Test func theBoardShowsATicketOnceAndSaysWhatHoldsItUp() async throws {
    let desk = await made(.everyday)
    await desk.queue.refresh()
    let groups = BoardGroup.all(try #require(desk.board.state.value), desk.queue.state.value)
    let rows = groups.flatMap(\.rows)
    #expect(Set(rows.map(\.key)).count == rows.count)
    let heldUp = try #require(groups.first { $0.id == "Held up" })
    #expect(heldUp.rows.first { $0.key == "LIB-45" }?.detail.contains("LIB-29, which was cancelled") == true)
  }

  @Test func aFileHeaderIsNoRemovedLine() throws {
    let text = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- old\n+new\n"
    let change = Change(commit: "c", digest: "d", bytes: Data(text.utf8))
    #expect(change.lines.map { FactoryDiffLine($0).kind }.prefix(6) == [.hunk, .hunk, .hunk, .hunk, .removed, .added])
    #expect(FactoryDiffLine(change.lines[4]).content == "-- old")
  }

  // MARK: Commands

  private func kinds(_ answer: Answer?) -> Set<FactoryCommand.Kind> {
    Set((answer?.offers ?? []).compactMap { if case .command(let kind) = $0 { kind } else { nil } })
  }

  @Test func anApprovalCanBeTakenBackAfterItWasReadAndLeft() async throws {
    let desk = await made(.everyday, pace: 0.2)
    let decision = try await opened(desk)
    let place = Desk.Place.approval(decision.summary.id)
    await decision.controller.prepare()
    await desk.send(.approve, about: place)
    #expect(desk.answer(place)?.title == "You approved this")
    #expect(desk.answer(place)?.offers == [.command(.withdraw), .understood])

    // The request is gone from the list, and yet the owner finds the way back to it.
    decision.controller.command.dismiss()
    desk.leave()
    #expect(desk.board.state.value?.approvals.contains { $0.id == decision.summary.id } == false)
    #expect(desk.sent.map(\.place) == [place])
    await desk.send(.withdraw, about: place)
    #expect(desk.answer(place)?.title == "You took the approval back")
    #expect(desk.answer(place)?.offers == [.understood])
  }

  @Test func aRejectionStaysInSightUntilItWasRead() async throws {
    let desk = await made(.everyday)
    let decision = try await opened(desk)
    let place = Desk.Place.approval(decision.summary.id)
    await desk.send(.reject, about: place, "Not now")
    desk.leave()
    #expect(desk.sent.map(\.answer.title) == ["You rejected this"])
    decision.controller.command.dismiss()
    #expect(desk.sent.isEmpty)
  }

  @Test func anItemOffersWhatTheFactoryListsAndNothingWhenThatIsOld() async throws {
    let desk = await made(.everyday)
    let items = try #require(desk.board.state.value?.items)
    for item in items {
      desk.open(.item(item.id))
      #expect(kinds(desk.answer(.item(item.id))) == Set(item.status.offers.map { $0 == .resume ? .resume : .cancel }))
    }
    #expect(items.contains { $0.status.offers.contains(.resume) } && items.contains { $0.status.offers.isEmpty })

    let old = await made(.goesOffline, pace: 0.3)
    await old.queue.refresh()
    let ticket = try #require(old.queue.state.value?.answer?.tickets.first(where: old.board.state.value!.canStart)).key
    old.open(.ticket(ticket))
    #expect(kinds(old.answer(.ticket(ticket))) == [.start])
    let item = try #require(old.board.state.value?.items.first { !$0.status.offers.isEmpty })
    old.open(.item(item.id))
    #expect(!kinds(old.answer(.item(item.id))).isEmpty)
    try await Task.sleep(for: .milliseconds(3_500))
    await old.board.refresh()
    #expect(old.answer(.ticket(ticket)) == nil)
    #expect(old.answer(.item(item.id)) == nil)
  }

  @Test func whatThisFactoryDoesNotTakeIsLeftToTheTerminal() async throws {
    let source = LimitedSource(.everyday, takes: [.approve, .reject])
    let desk = await made(source)
    let item = try #require(desk.board.state.value?.items.first { $0.status.offers.contains(.cancel) })
    desk.open(.item(item.id))
    #expect(desk.answer(.item(item.id))?.title == "Do this in the terminal")
    await desk.send(.cancel, about: .item(item.id))
    #expect(await source.sent == 0)
  }

  @Test func aStoppedItemGoesOnAndAnotherOneEnds() async throws {
    let desk = await made(.everyday)
    let items = try #require(desk.board.state.value?.items)
    let stopped = try #require(items.first { $0.status.offers.contains(.resume) }).id
    desk.open(.item(stopped))
    await desk.send(.resume, about: .item(stopped))
    #expect(desk.answer(.item(stopped))?.title == "The factory lets the work go on")
    #expect(desk.board.state.value?.item(stopped)?.status.attention == .working)

    let other = try #require(items.first { $0.status.offers.contains(.cancel) && $0.id != stopped }).id
    desk.open(.item(other))
    await desk.send(.cancel, about: .item(other), "No longer needed")
    #expect(desk.answer(.item(other))?.title == "The factory ends this item")
    try await Task.sleep(for: .milliseconds(300))
    await desk.board.refresh()
    #expect(desk.board.state.value?.item(other)?.status.attention == .cancelled)
  }

  @Test func onlyATicketThatCanStartIsStartedAndItsPageStays() async throws {
    let desk = await made(.everyday)
    await desk.queue.refresh()
    let board = try #require(desk.board.state.value)
    let tickets = try #require(desk.queue.state.value?.answer?.tickets)
    for ticket in tickets {
      desk.open(.ticket(ticket.key))
      #expect((desk.answer(.ticket(ticket.key)) != nil) == board.canStart(ticket))
    }
    let ticket = try #require(tickets.first(where: board.canStart))
    await desk.send(.start, about: .ticket(ticket.key))
    #expect(desk.answer(.ticket(ticket.key))?.title == "The factory has taken this ticket")
    #expect(desk.listed(ticket.key) == nil)
    #expect(desk.ticket(ticket.key) == ticket)
    #expect(desk.board.state.value?.items.contains { $0.ticket == ticket.key } == true)
  }

  @Test func aLostCommandIsSentOnceAndSettledWhileItsPageIsClosed() async throws {
    let desk = await made(.answerLost, pace: 0.1)
    let item = try #require(desk.board.state.value?.items.first { $0.status.offers.contains(.cancel) }).id
    desk.open(.item(item))
    await desk.send(.cancel, about: .item(item))
    #expect(desk.answer(.item(item))?.offers == [.ask, .giveUp])
    desk.leave()
    #expect(desk.sent.map(\.answer.tone) == [.attention])
    let following = Task { await desk.follow() }
    try await Task.sleep(for: .milliseconds(1_800))
    following.cancel()
    #expect(desk.sent.map(\.answer.title) == ["The factory ends this item"])

    let source = LimitedSource(.everyday, isDeaf: true)
    let deaf = await made(source)
    deaf.open(.item(item))
    await deaf.send(.cancel, about: .item(item))
    deaf.open(.item(item))
    await deaf.send(.cancel, about: .item(item))
    #expect(await source.sent == 1)
  }

  @Test func nothingIsOfferedWhileTheDeviceCannotTellWhatWasSent() async throws {
    let desk = await made(LimitedSource(.everyday, problem: .loginUnavailable))
    let item = try #require(desk.board.state.value?.items.first { !$0.status.offers.isEmpty }).id
    desk.open(.item(item))
    await desk.command(.item(item))?.ask()
    #expect(desk.answer(.item(item))?.offers == [.ask])
    let decision = try await opened(desk)
    await decision.controller.command.ask()
    #expect(Answer(decision.controller).offers == [.ask])
  }

  // MARK: Keys

  /// Presses keys in a window that is never on the screen. The keyboard of this Mac is not touched.
  private let down = "\u{F701}"
  private struct Keys {
    let window: NSWindow
    init(_ desk: Desk) async throws { try await self.init(DeskView(desk: desk)) }
    init(_ view: some View) async throws {
      window = NSWindow(
        contentRect: CGRect(x: 0, y: 0, width: 1_180, height: 900), styleMask: [.titled], backing: .buffered,
        defer: false)
      window.isReleasedWhenClosed = false
      window.contentView = NSHostingView(rootView: view.factoryTheme(.solarizedDark))
      window.layoutIfNeeded()
      try await Task.sleep(for: .milliseconds(300))
    }
    @discardableResult
    func press(_ key: String, _ modifiers: NSEvent.ModifierFlags = []) async throws -> Bool {
      let event = try #require(
        NSEvent.keyEvent(
          with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: window.windowNumber,
          context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false,
          keyCode: key == "\r" ? 36 : key == "\u{1b}" ? 53 : key == down ? 125 : 0))
      let isTaken = window.performKeyEquivalent(with: event)
      try await Task.sleep(for: .milliseconds(200))
      return isTaken
    }
  }

  @Test func eachCommandNeedsASecondKeyAndEscapeSendsNothing() async throws {
    let source = LimitedSource(.everyday, pace: 0.3)
    let desk = await made(source)
    await desk.queue.refresh()
    let board = try #require(desk.board.state.value)
    let stopped = try #require(board.items.first { $0.status.offers.contains(.resume) }).id
    let other = try #require(board.items.first { $0.status.offers.contains(.cancel) && $0.id != stopped }).id
    let ticket = try #require(desk.queue.state.value?.answer?.tickets.first(where: board.canStart)).key
    let requests = board.approvals.map(\.id)
    let keys = try await Keys(desk)
    let steps: [(Desk.Place, String, String)] = [
      (.approval(requests[0]), "a", "You approved this"), (.approval(requests[0]), "b", "You took the approval back"),
      (.item(stopped), "g", "The factory lets the work go on"), (.item(other), "e", "The factory ends this item"),
      (.ticket(ticket), "s", "The factory has taken this ticket"),
    ]
    for (count, (place, key, end)) in steps.enumerated() {
      desk.open(place)
      try await Task.sleep(for: .milliseconds(300))
      #expect(try await keys.press(key, [.command, .shift]), "\(key)")
      try await keys.press("\u{1b}")
      #expect(await source.sent == count, "\(key)")
      #expect(desk.place == place)
      try await keys.press(key, [.command, .shift])
      try await keys.press("\r", .command)
      #expect(await source.sent == count + 1, "\(key)")
      #expect(desk.answer(place)?.title == end)
      try await keys.press("\r")
      #expect(desk.command(place)?.state == .ready, "\(key)")
    }
    // A rejection needs a reason, so without one the second key does nothing.
    desk.open(.approval(requests[1]))
    try await Task.sleep(for: .milliseconds(300))
    #expect(try await keys.press("j", [.command, .shift]))
    try await keys.press("\r", .command)
    #expect(await source.sent == steps.count)
    try await keys.press("\u{1b}")
    try await keys.press("\u{1b}")
    #expect(desk.place == nil)
  }

  @Test func aTicketIsReachedAndOpenedWithTheKeysAlone() async throws {
    let desk = await made(.everyday)
    await desk.queue.refresh()
    desk.page = .board
    let rows = BoardGroup.all(try #require(desk.board.state.value), desk.queue.state.value).flatMap(\.rows)
    let ticket = try #require(rows.first { if case .ticket = $0.place { true } else { false } })
    let keys = try await Keys(desk)
    for _ in 0...(try #require(rows.firstIndex(of: ticket))) { try await keys.press(down, .command) }
    #expect(desk.place == nil)
    try await keys.press("\r", .command)
    #expect(desk.place == ticket.place)
    #expect(desk.page == .needsYou)
  }

  // MARK: Sign-in

  /// A device that keeps no login.
  struct NoLogins: LoginStore {
    func token(for _: URL) -> String? { nil }
    func keep(_: String, for _: URL) {}
    func forget(_: URL) {}
  }

  @Test func returnSignsInAndAFailedSignInPromisesNoOtherTry() async throws {
    let settings = try #require(UserDefaults(suiteName: "sign-in-\(UUID().uuidString)"))
    let session = FactorySession(logins: NoLogins(), settings: settings, folder: .temporaryDirectory)
    // A window that is not on the screen counts as in the background, where the gate itself starts nothing.
    let running = Task { await session.run() }
    defer { running.cancel() }
    let keys = try await Keys(FactoryGate(session) { _ in Text("In") })
    func fields(_ view: NSView) -> [NSTextField] {
      ((view as? NSTextField).map { $0.isEditable ? [$0] : [] } ?? []) + view.subviews.flatMap(fields)
    }
    let found = fields(try #require(keys.window.contentView))
    try #require(found.count == 2)
    for (field, text) in zip(found, ["http://127.0.0.1:9", "made-up"]) {
      #expect(keys.window.makeFirstResponder(field))
      let editor = try #require(field.currentEditor() as? NSTextView)
      editor.insertText(text, replacementRange: editor.selectedRange())
      try await Task.sleep(for: .milliseconds(100))
    }
    #expect(try await keys.press("\r"))
    try await Task.sleep(for: .milliseconds(500))
    guard case .signedOut(let problem?) = session.state else {
      Issue.record("\(session.state)")
      return
    }
    #expect(problem == .source(.offline))
    #expect(!problem.text.contains("keeps trying"))
  }
#endif
