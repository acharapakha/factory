// The app's target holds this folder too. Only the package next to it defines this.
#if SCREEN_TESTS
  import AppKit
  import FactoryBoard
  import FactoryEntry
  import FactoryStandIn
  import FactoryTheme
  import Foundation
  import SwiftUI
  import Testing

  @testable import FactoryAPI
  @testable import FactoryMacScreens
  @testable import FactoryModel

  /// One after another: they share the main thread. None counts on time: they wait for what can be seen.
  @Suite(.serialized) struct Screens {
    /// The made-up factory, a hundred times faster.
    private func made(_ scenario: Scenario, pace: Double = 0.01) async -> Desk {
      await made(StandInSource(scenario, pace: pace))
    }
    private func made(_ source: any FactorySource) async -> Desk {
      let desk = Desk(FactoryDesk(source))
      await desk.board.refresh()
      return desk
    }
    /// Opens the critical request, which stands first.
    private func opened(_ desk: Desk) async throws -> ApprovalController {
      let id = try #require(desk.board.state.value?.approvals.first?.id)
      desk.open(.approval(id))
      let decision = try #require(desk.core.approval(id))
      await decision.card.refresh()
      return decision
    }

    /// The made-up factory, in which a test can change something and hold back an answer. Like the real one it keeps a note
    /// of each command until it is told to forget it. It gives a sign only when a test wants one.
    private actor TestSource: FactorySource {
      enum Call: Hashable { case board, approval, detail, queue }
      nonisolated let inner: StandInSource
      nonisolated var boardReads: BoardReads { inner.boardReads }
      nonisolated let kinds: Set<FactoryCommand.Kind>
      /// No command gets an answer, and there is never a receipt.
      nonisolated let isDeaf: Bool
      nonisolated let problem: SourceProblem?
      private(set) var sent: [FactoryCommand] = []
      private(set) var notes: [FactoryCommand]
      private(set) var calls: [Call: Int] = [:]
      private(set) var waiting: [Call: [CheckedContinuation<Void, Never>]] = [:]
      private var held: Set<Call> = []
      var canForget = true
      var isCardSilent = false
      var isOffline = false
      /// This login may not read the project.
      var isDenied = false
      var newDigest: Digest?
      var text: TicketText?
      var edit: @Sendable (inout ItemRecord) -> Void = { _ in }
      var editQueue: @Sendable (TicketQueue) -> TicketQueue = { $0 }
      init(
        _ scenario: Scenario, takes kinds: Set<FactoryCommand.Kind> = Set(FactoryCommand.Kind.allCases),
        pace: Double = 0.01, isDeaf: Bool = false, problem: SourceProblem? = nil, notes: [FactoryCommand] = []
      ) {
        inner = StandInSource(scenario, pace: pace)
        (self.kinds, self.isDeaf, self.problem, self.notes) = (kinds, isDeaf, problem, notes)
      }
      func set(_ change: @Sendable (isolated TestSource) -> Void) { change(self) }
      func hold(_ call: Call) { held.insert(call) }
      func release(_ call: Call) {
        held.remove(call)
        waiting.removeValue(forKey: call)?.forEach { $0.resume() }
      }
      func isWaiting(_ call: Call, _ count: Int = 1) -> Bool { waiting[call]?.count ?? 0 == count }

      private func pass(_ call: Call) async throws(SourceProblem) {
        calls[call, default: 0] += 1
        if held.contains(call) { await withCheckedContinuation { waiting[call, default: []].append($0) } }
        if isOffline { throw .offline }
      }
      func board() async throws(SourceProblem) -> Board {
        try await pass(.board)
        if isDenied { throw .gone }
        let board = try await inner.board()
        let records = board.items.map { item in
          var record = item.record
          edit(&record)
          return record
        }
        let approvals = board.approvals.map { old in
          ApprovalSummary(
            id: old.id, item: old.item, title: old.title, askedAt: old.askedAt, critical: old.critical,
            digest: newDigest ?? old.digest, isDecidable: old.isDecidable)
        }
        return Board(
          project: board.project, asOf: board.asOf, records: records, hasOlder: board.hasOlder, approvals: approvals,
          knowsAllApprovals: board.knowsAllApprovals)
      }
      func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
        try await pass(.approval)
        if isCardSilent { throw .noAnswer }
        let card = try await inner.approval(id)
        return ApprovalCard(
          id: card.id, digest: newDigest ?? card.digest, title: card.title, end: card.end,
          isDecidable: card.isDecidable,
          critical: card.critical, would: card.lines.map(\.text).joined(separator: "\n"), isUntrusted: card.isUntrusted,
          steps: card.steps, evidence: card.evidence, change: card.change, isWithdrawable: card.isWithdrawable)
      }
      func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
        try await pass(.detail)
        return try await inner.detail(of: item)
      }
      func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
        try await pass(.queue)
        return editQueue(try await inner.queue(refresh))
      }
      func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer {
        if let text { .text(text) } else { try await inner.text(of: ticket) }
      }
      nonisolated func changes() -> AsyncStream<Void> { AsyncStream { _ in } }
      nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { kinds.contains(kind) }
      func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
        try await inner.question(for: approval, digest: digest)
      }
      func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
        sent.append(command)
        notes.append(command)
        if isDeaf { throw AnswerLost() }
        return try await inner.send(command)
      }
      func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
        isDeaf ? nil : try await inner.outcome(of: command)
      }
      func unsettled() async throws(SourceProblem) -> [FactoryCommand] {
        if let problem { throw problem }
        return notes
      }
      func forget(_ command: FactoryCommand) async -> Bool {
        if canForget { notes.removeAll { $0.id == command.id } }
        return canForget
      }
    }
    /// Waits for what can be seen. The limit is only for a test that fails.
    private static func until(
      _ location: SourceLocation = #_sourceLocation, _ isSo: () async throws -> Bool
    ) async throws {
      let end = ContinuousClock.now + .seconds(30)
      while try await !isSo() {
        try #require(ContinuousClock.now < end, "It never came", sourceLocation: location)
        try await Task.sleep(for: .milliseconds(5))
      }
    }
    /// Confirms something and says yes to it.
    private func say(_ kind: FactoryCommand.Kind, about place: Desk.Place, _ words: String = "", at desk: Desk)
      async throws
    {
      desk.core.confirm(.command(kind), about: place)
      guard let id = desk.core.confirmation?.id else { return }
      try await Self.until { desk.core.confirmation?.readiness != .asking }
      desk.core.hasShownAll(id)
      await desk.core.carryOut(id, words)
    }
    /// Says yes to what is being confirmed.
    private func yes(_ desk: Desk, _ words: String = "") async throws {
      await desk.core.carryOut(try #require(desk.core.confirmation?.id), words)
    }
    private func first(_ desk: Desk, _ offer: ItemAction) throws -> Desk.Place {
      .item(try #require(desk.board.state.value?.items.first { $0.status.offers.contains(offer) }).id)
    }

    @Test func aLostAnswerIsNoSuccessAndBringsNoSecondOne() async throws {
      let desk = await made(TestSource(.everyday, isDeaf: true))
      let decision = try await opened(desk)
      try await say(.approve, about: .approval(decision.id), at: desk)
      let answer = Answer(decision)
      #expect(answer.tone == .attention)
      #expect(answer.offers == [.ask, .giveUp])

      // Whoever leaves and comes back finds the same answer, though the request is gone from the list.
      desk.leave()
      await desk.board.refresh()
      #expect(desk.sent.map(\.place) == [.approval(decision.id)])
      desk.open(.approval(decision.id))
      #expect(desk.core.approval(decision.id) === decision)
    }

    @Test func anUnsettledAnswerSurvivesAChangedRequest() async throws {
      let source = TestSource(.everyday, isDeaf: true)
      let desk = await made(source)
      let decision = try await opened(desk)
      let id = decision.id
      try await say(.approve, about: .approval(decision.id), at: desk)
      await source.set { $0.newDigest = "changed" }
      await desk.board.refresh()
      desk.open(.approval(id))
      #expect(desk.core.approval(id) === decision)
      #expect(Answer(decision).offers == [.ask, .giveUp])

      // Only the owner ends the waiting, and then has to read what is asked now.
      desk.core.confirm(.giveUp, about: .approval(id))
      try await yes(desk)
      #expect(Answer(decision).offers == [.openAnew])
    }

    @Test func anOldRequestOffersNoAnswer() async throws {
      let source = TestSource(.everyday)
      let decision = try await opened(await made(source))
      #expect(Answer(decision).offers == [.command(.approve), .command(.reject)])
      await source.set { $0.isOffline = true }
      await decision.card.refresh()
      #expect(Answer(decision).offers.isEmpty)
    }

    @Test func aChangeThatCannotBeReadCannotBeApproved() async throws {
      let decision = try await opened(await made(.changeUnreadable))
      #expect(Answer(decision).offers == [.command(.reject)])
    }

    @Test func aChangedRequestHasToBeOpenedAnew() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let decision = try await opened(desk)
      await source.set { $0.newDigest = "changed" }
      await decision.card.refresh()
      #expect(Answer(decision).offers == [.openAnew])
      await desk.openAnew(decision)
      let next = try #require(desk.core.approval(decision.id))
      await next.card.refresh()
      #expect(Answer(next).offers == [.command(.approve), .command(.reject)])
    }

    @Test func onlyAFreshAndCompleteAnswerSaysThatNobodyIsNeeded() async {
      let calm = await made(.nobodyNeeded).board.state
      #expect(headline(calm) == "Nobody is needed")
      var old = calm
      old.apply(.problem(.offline))
      #expect(headline(old) == "Nobody was needed")
      #expect(await !made(.inboxUnknown).board.state.value!.nobodyIsNeeded)
    }

    @Test func aLongTitleIsWholeInLargeWords() {
      func height(_ view: some View) -> CGFloat {
        NSHostingView(rootView: view.frame(width: 400).environment(\.dynamicTypeSize, .accessibility3)).fittingSize
          .height
      }
      func queueRow(_ words: Int) -> some View {
        QueueRow(
          tone: .info, title: .init(Array(repeating: "library", count: words).joined(separator: " "), from: .ticket), state: "", detail: nil)
      }
      #expect(height(queueRow(40)) > height(queueRow(20)))
    }

    // MARK: Commands

    private func kinds(_ answer: Answer?) -> Set<FactoryCommand.Kind> {
      Set((answer?.offers ?? []).compactMap { if case .command(let kind) = $0 { kind } else { nil } })
    }

    @Test func aConfirmationClosesWhenWhatItShowedHasChanged() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = try first(desk, .resume)
      guard case .item(let id) = place else { return }
      desk.open(place)
      desk.core.confirm(.command(.cancel), about: place)
      await desk.board.refresh()
      #expect(desk.core.isConfirmationValid)
      // Another run of the same item was stopped. Its offers are the same.
      await source.set { $0.edit = { if $0.id == id { $0.facts.stage = "review" } } }
      await desk.board.refresh()
      #expect(kinds(desk.answer(place)).contains(.cancel))
      try await yes(desk, "No longer needed")
      #expect(await source.sent.isEmpty)
      #expect(desk.core.confirmation == nil)
      #expect(desk.core.note?.contains("has changed") == true)

      let next = TestSource(.nothingOpen)
      let free = await made(next)
      await free.queue.refresh()
      free.open(.ticket("LIB-44"))
      free.core.confirm(.command(.start), about: .ticket("LIB-44"))
      await next.set {
        $0.editQueue = { queue in
          let tickets = (queue.answer?.tickets ?? []).map {
            TicketQueue.Ticket(
              key: $0.key, title: "Something else", url: $0.url, isStarted: $0.isStarted, priority: $0.priority,
              createdAt: $0.createdAt, isReady: $0.isReady, dependsOn: $0.dependsOn)
          }
          return TicketQueue(
            answer: .init(at: .now, tickets: tickets, isComplete: true), failure: nil, isAsking: false,
            canRefreshFrom: nil)
        }
      }
      // An open page closes it by itself.
      let keys = try await Keys(free)
      await free.queue.refresh()
      try await Self.until { free.core.confirmation == nil }
      keys.window.close()
      #expect(await next.sent.isEmpty)
      #expect(free.core.note?.contains("has changed") == true)
    }

    @Test func givingUpAsksFirstAndSaysWhenItCannotForget() async throws {
      let source = TestSource(.everyday, isDeaf: true)
      let desk = await made(source)
      let place = try first(desk, .cancel)
      desk.open(place)
      try await say(.cancel, about: place, at: desk)
      #expect(desk.answer(place)?.offers == [.ask, .giveUp])
      desk.core.confirm(.giveUp, about: place)
      #expect(await source.notes.count == 1)
      let text = Asking(givingUp: desk.core.command(place)?.state.command?.action).consequence
      #expect(text.contains("End item") && text.contains("doesn't cancel"))
      await source.set { $0.canForget = false }
      try await yes(desk)
      #expect(desk.core.note?.contains("can't stop asking") == true)
      #expect(desk.core.command(place)?.state.isUnsettled == true)
      await source.set { $0.canForget = true }
      desk.core.confirm(.giveUp, about: place)
      try await yes(desk)
      #expect(await source.notes.isEmpty)
      #expect(desk.core.command(place)?.state == .ready)
    }

    @Test func anUnreadResultIsNotGivenToAChangedRequest() async throws {
      let source = TestSource(.refused)
      let desk = await made(source)
      let decision = try await opened(desk)
      let place = Desk.Place.approval(decision.id)
      try await say(.reject, about: place, "Not now", at: desk)
      await source.set { $0.newDigest = "changed" }
      await desk.board.refresh()
      desk.leave()
      desk.open(place)
      #expect(desk.core.approval(decision.id) === decision)
      #expect(desk.answer(place)?.title == "Your answer was not carried out")
      await desk.core.command(place)?.dismiss()
      desk.open(place)
      #expect(desk.core.approval(decision.id)?.digest == "changed")

      // A receipt from before the start of the app says that it is about something else.
      let old = FactoryCommand(.reject(decision.id, digest: "earlier", reason: ""))
      let next = await made(TestSource(.everyday, isDeaf: true, notes: [old]))
      let reopened = try await opened(next)
      await reopened.command.ask()
      #expect(next.answer(place)?.text.hasPrefix("It was about what this asked before.") == true)
    }

    @Test func anApprovalStaysInReachUntilACardSaysWhetherItCanBeTakenBack() async throws {
      let source = TestSource(.everyday, pace: 0.5)
      let desk = await made(source)
      let decision = try await opened(desk)
      let place = Desk.Place.approval(decision.id)
      await source.set { $0.isCardSilent = true }
      try await say(.approve, about: place, at: desk)
      // First the owner reads how it ended.
      #expect(desk.answer(place)?.offers == [.understood])
      #expect(await source.notes.count == 1)
      await desk.core.command(place)?.dismiss()
      desk.leave()
      try await Self.until { await source.notes.isEmpty }
      #expect(desk.sent.map(\.place) == [place])
      await source.set { $0.isCardSilent = false }
      await desk.core.follow()
      desk.open(place)
      #expect(kinds(desk.answer(place)) == [.withdraw])
      try await say(.withdraw, about: place, at: desk)
      #expect(desk.answer(place)?.title == "You took the approval back")
      await desk.core.command(place)?.dismiss()
      desk.leave()
      try await Self.until {
        await desk.core.follow()
        return desk.sent.isEmpty
      }
    }

    @Test func aClosedPageLeavesNothingBehind() async throws {
      let desk = await made(.everyday)
      let id = try await opened(desk).id
      let items = desk.board.state.value?.items ?? []
      for item in items { desk.open(.item(item.id)) }
      #expect(desk.core.approval(id) == nil)
      #expect(items.count { desk.core.command(.item($0.id)) != nil } == 1)
    }

    @Test func anItemOffersWhatTheFactoryListsAndNothingWhenThatIsOld() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      // What the pages say about these made-up items, not what the code works out.
      let expected: [ItemID: Set<FactoryCommand.Kind>] = [
        "item-35": [.resume, .cancel], "item-38": [.cancel], "item-40": [], "item-31": [],
      ]
      for (id, offered) in expected {
        desk.open(.item(id))
        #expect(kinds(desk.answer(.item(id))) == offered, "\(id)")
      }
      desk.open(.item("item-35"))
      let keys = try await Keys(desk)
      defer { keys.window.close() }
      try await keys.press("e", [.command, .shift])
      try await keys.type("Already resolved")
      let sheet = try #require(desk.core.confirmation)
      await source.set { $0.isOffline = true }
      await desk.board.refresh()
      #expect(desk.core.offers(.item("item-35")).isEmpty)
      #expect(desk.whyChecking().contains("can't be reached"))
      #expect(try await !keys.tryKey("\r", .command))
      #expect(desk.core.confirmation == sheet && desk.core.note == nil)
      await source.set { $0.isOffline = false }
      await desk.board.refresh()
      guard desk.core.confirmation == sheet else { return }
      try await keys.press("\r", .command)
      try await Self.until { await !source.sent.isEmpty }
      guard case .cancel(_, _, "Already resolved") = await source.sent.first?.action else {
        Issue.record("Lost the typed reason")
        return
      }
    }

    @Test func whatThisFactoryDoesNotTakeIsLeftToTheTerminal() async throws {
      let source = TestSource(.everyday, takes: [.approve, .reject])
      let desk = await made(source)
      let place = try first(desk, .cancel)
      desk.open(place)
      #expect(desk.answer(place)?.title == "Do this in the terminal")
      try await say(.cancel, about: place, at: desk)
      #expect(await source.sent.isEmpty)
    }

    @Test func aStoppedItemGoesOnAndAnotherOneEnds() async throws {
      let desk = await made(.everyday)
      desk.open(.item("item-35"))
      try await say(.resume, about: .item("item-35"), at: desk)
      #expect(desk.answer(.item("item-35"))?.title == "The factory lets the work go on")
      #expect(desk.board.state.value?.item("item-35")?.status.attention == .working)
      desk.open(.item("item-38"))
      try await say(.cancel, about: .item("item-38"), "No longer needed", at: desk)
      #expect(desk.answer(.item("item-38"))?.title == "The factory ends this item")
      try await Self.until {
        await desk.board.refresh()
        return desk.board.state.value?.item("item-38")?.status.attention == .cancelled
      }
    }

    @Test func aStartedTicketKeepsItsPage() async throws {
      let desk = await made(.nothingOpen)
      await desk.queue.refresh()
      desk.open(.ticket("LIB-51"))
      try await say(.start, about: .ticket("LIB-51"), at: desk)
      #expect(desk.answer(.ticket("LIB-51"))?.title == "The factory has taken this ticket")
      #expect(desk.listed("LIB-51") == nil)
      #expect(desk.core.ticket("LIB-51")?.title == "Warn when a library is closed for repairs")
      #expect(desk.board.state.value?.items.contains { $0.ticket == "LIB-51" } == true)
    }

    @Test func aLostCommandIsSentOnceAndSettledWhileItsPageIsClosed() async throws {
      let desk = await made(.answerLost, pace: 0.1)
      let place = try first(desk, .cancel)
      desk.open(place)
      try await say(.cancel, about: place, at: desk)
      #expect(desk.answer(place)?.offers == [.ask, .giveUp])
      desk.leave()
      #expect(desk.sent.map(\.tone) == [.attention])
      let following = Task { await desk.core.run() }
      try await Self.until { desk.sent.map(\.state) == ["The factory ends this item"] }
      following.cancel()

      let source = TestSource(.everyday, isDeaf: true)
      let deaf = await made(source)
      deaf.open(place)
      try await say(.cancel, about: place, at: deaf)
      deaf.leave()
      deaf.open(place)
      try await say(.cancel, about: place, at: deaf)
      #expect(await source.sent.count == 1)
    }

    @Test func nothingIsOfferedWhileTheDeviceCannotTellWhatWasSent() async throws {
      let desk = await made(TestSource(.everyday, problem: .loginUnavailable))
      let place = try first(desk, .cancel)
      desk.open(place)
      await desk.core.command(place)?.ask()
      #expect(desk.answer(place)?.offers == [.ask])
      let decision = try await opened(desk)
      await decision.command.ask()
      #expect(Answer(decision).offers == [.ask])
    }

    @Test func askingAgainReadsAllThatIsShown() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      await desk.queue.refresh()
      func reads(at place: Desk.Place) async -> Set<TestSource.Call> {
        desk.open(place)
        let before = await source.calls
        await desk.refresh()
        let after = await source.calls
        return Set(after.filter { $1 > before[$0] ?? 0 }.keys)
      }
      #expect(await reads(at: .approval("approval-41")) == [.board, .approval, .detail])
      #expect(await reads(at: .item("item-38")) == [.board, .detail])
      #expect(await reads(at: .ticket("LIB-51")) == [.board, .queue])

      // Why: after a refusal of the project the open page stayed empty although the project was readable again.
      desk.open(.approval("approval-41"))
      await source.set { $0.isDenied = true }
      await desk.refresh()
      #expect(desk.core.approval("approval-41")?.card.state.value == nil)
      await source.set { $0.isDenied = false }
      await desk.refresh()
      #expect(desk.core.approval("approval-41")?.card.state.value != nil && desk.detail?.state.value != nil)
    }

    @Test func whoeverHasGoneElsewhereIsNotTakenBack() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let decision = try await opened(desk)
      await source.set { $0.newDigest = "changed" }
      await source.hold(.board)
      let opening = Task { await desk.openAnew(decision) }
      try await Self.until { await source.isWaiting(.board) }
      desk.open(.item("item-38"))
      await source.release(.board)
      await opening.value
      #expect(desk.place == .item("item-38"))
      desk.open(.approval(decision.id))
      #expect(desk.core.approval(decision.id)?.digest == "changed")
    }

    // MARK: Keys

    /// What the desk says at one moment. A view that has it has been drawn with all of it.
    private struct Moment: Equatable {
      let page: Desk.Page
      let place: Desk.Place?
      let confirming: FactoryModel.Confirmation?
      let answer: Answer?
      init(_ desk: Desk) {
        (page, place, confirming) = (desk.page, desk.place, desk.core.confirmation)
        answer = desk.place.flatMap(desk.answer)
      }
    }
    @MainActor private final class Drawn { var last: Moment? }
    private struct Watched: View {
      let desk: Desk
      let drawn: Drawn
      var body: some View {
        DeskView(desk: desk).onChange(of: Moment(desk), initial: true) { drawn.last = $1 }
      }
    }
    /// Presses keys in a window that is never on the screen. The keyboard of this Mac is not touched.
    private struct Keys {
      static let down = "\u{F701}"
      let window: NSWindow
      private var isDrawn: () -> Bool = { true }
      init(_ desk: Desk, _ text: DynamicTypeSize = .large, size: CGSize = CGSize(width: 1_180, height: 900))
        async throws
      {
        let drawn = Drawn()
        try await self.init(Watched(desk: desk, drawn: drawn).environment(\.dynamicTypeSize, text), size: size)
        isDrawn = { drawn.last == Moment(desk) }
      }
      init(_ view: some View, size: CGSize = CGSize(width: 1_180, height: 900)) async throws {
        window = NSWindow(
          contentRect: CGRect(origin: .zero, size: size), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        let host = NSHostingView(rootView: view.factoryTheme(.solarizedDark))
        host.sizingOptions = [.minSize]
        window.contentView = host
        window.setContentSize(size)
        window.layoutIfNeeded()
      }
      /// Presses once, when all that the desk says is drawn. False when nothing takes the key.
      func tryKey(_ key: String, _ modifiers: NSEvent.ModifierFlags = []) async throws -> Bool {
        try await Screens.until { isDrawn() }
        let event = try #require(
          NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: window.windowNumber,
            context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false,
            keyCode: key == "\r" ? 36 : key == "\u{1b}" ? 53 : key == Self.down ? 125 : 0))
        return window.performKeyEquivalent(with: event)
      }
      /// Presses until something takes it, which happens once.
      func press(
        _ key: String, _ modifiers: NSEvent.ModifierFlags = [], _ location: SourceLocation = #_sourceLocation
      ) async throws {
        try await Screens.until(location) { try await tryKey(key, modifiers) }
      }
      var sides: NSSplitViewController? { Self.sides(window.contentView) }
      private static func sides(_ view: NSView?) -> NSSplitViewController? {
        (view as? NSSplitView)?.delegate as? NSSplitViewController ?? view?.subviews.lazy.compactMap(sides).first
      }
      var fields: [NSTextField] { Self.fields(window.contentView) }
      private static func fields(_ view: NSView?) -> [NSTextField] {
        guard let view else { return [] }
        return ((view as? NSTextField).map { $0.isEditable ? [$0] : [] } ?? []) + view.subviews.flatMap(fields)
      }
      func type(_ text: String, into index: Int = 0) async throws {
        try await Screens.until { fields.count > index }
        let field = fields[index]
        #expect(window.makeFirstResponder(field))
        let editor = try #require(field.currentEditor() as? NSTextView)
        editor.insertText(text, replacementRange: editor.selectedRange())
      }
    }

    @Test func eachCommandNeedsASecondKeyAndEscapeSendsNothing() async throws {
      let steps: [(Scenario, Desk.Place, String, String)] = [
        (.everyday, .approval("approval-41"), "a", "You approved this"),
        (.everyday, .approval("approval-41"), "b", "You took the approval back"),
        (.everyday, .item("item-35"), "g", "The factory lets the work go on"),
        (.everyday, .item("item-38"), "e", "The factory ends this item"),
        (.nothingOpen, .ticket("LIB-51"), "s", "The factory has taken this ticket"),
      ]
      let (work, free) = (TestSource(.everyday, pace: 0.5), TestSource(.nothingOpen, pace: 0.5))
      let desks = [Scenario.everyday: (work, await made(work)), .nothingOpen: (free, await made(free))]
      for (scenario, place, key, end) in steps {
        let (source, desk) = try #require(desks[scenario])
        await desk.queue.refresh()
        desk.open(place)
        let keys = try await Keys(desk)
        let count = await source.sent.count
        try await keys.press(key, [.command, .shift])
        #expect(desk.core.confirmation != nil)
        try await keys.press("\u{1b}")
        #expect(desk.core.confirmation == nil && desk.place == place, "\(key)")
        #expect(await source.sent.count == count, "\(key)")
        try await keys.press(key, [.command, .shift])
        try await keys.press("\r", .command)
        try await Self.until { desk.answer(place)?.title == end }
        #expect(await source.sent.count == count + 1, "\(key)")
        try await keys.press("\r")
        try await Self.until { desk.core.command(place)?.state == .ready }
        keys.window.close()
      }
    }

    /// Why: in a low window or in large words ⌘↩ approved while warnings stood out of sight. The keyboard alone has to
    /// lead to them, too.
    @Test func anApprovalWaitsUntilAllWarningsWereInSight() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.approval(try await opened(desk).id)
      let keys = try await Keys(desk, .accessibility5, size: CGSize(width: 900, height: 620))
      defer { keys.window.close() }
      for round in 0..<2 {
        try await keys.press("a", [.command, .shift])
        try await Self.until { desk.core.confirmation?.readiness == .ready(needsCode: false) }
        try await Task.sleep(for: .milliseconds(200))
        // What was read before Escape counts for nothing the next time.
        #expect(desk.core.confirmation?.isRead == false, "\(round)")
        #expect(try await !keys.tryKey("\r", .command), "\(round)")
        #expect(await source.sent.isEmpty)
        var pages = 0
        while desk.core.confirmation?.isRead == false, pages < 40 {
          try await keys.press(Keys.down, .command)
          try await Task.sleep(for: .milliseconds(60))
          pages += 1
        }
        #expect(desk.core.confirmation?.isRead == true && pages > 1, "\(pages) pages")
        if round == 0 { try await keys.press("\u{1b}") }
      }
      try await keys.press("\r", .command)
      try await Self.until { desk.answer(place)?.title == "You approved this" }
    }

    /// Why: the last line of a ticket is as much an order to the agents as its title.
    @Test func aStartWaitsUntilTheWholeTicketWasInSight() async throws {
      let source = TestSource(.nothingOpen)
      let lines = (0..<120).map { "Line \($0) of the ticket." }.joined(separator: "\n")
      await source.set { $0.text = TicketText(title: "Long", description: lines, comments: ["Last"], revision: "one") }
      let desk = await made(source)
      await desk.queue.refresh()
      desk.open(.ticket("LIB-51"))
      let keys = try await Keys(desk)
      defer { keys.window.close() }
      try await keys.press("s", [.command, .shift])
      try await Self.until { desk.core.confirmation?.text != nil }
      try await Task.sleep(for: .milliseconds(200))
      #expect(desk.core.confirmation?.isRead == false)
      #expect(try await !keys.tryKey("\r", .command))
      var pages = 0
      while desk.core.confirmation?.isRead == false, pages < 40 {
        try await keys.press(Keys.down, .command)
        try await Task.sleep(for: .milliseconds(60))
        pages += 1
      }
      #expect(desk.core.confirmation?.isRead == true && pages > 1, "\(pages) pages")
      #expect(await source.sent.isEmpty)
    }

    @Test func aRejectionNeedsAReasonAndIsSentWithTheKeys() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.approval(try await opened(desk).id)
      let keys = try await Keys(desk)
      try await keys.press("j", [.command, .shift])
      try await Self.until { keys.fields.count == 1 }
      #expect(try await !keys.tryKey("\r", .command))
      try await keys.type("Not like this")
      try await keys.press("\r", .command)
      try await Self.until { desk.answer(place)?.title == "You rejected this" }
      guard case .reject(_, _, let reason) = await source.sent.first?.action else {
        Issue.record("nothing was rejected")
        return
      }
      #expect(reason == "Not like this")
      try await keys.press("\r")
      try await keys.press("\u{1b}")
      #expect(desk.place == nil)
    }

    @Test func theKeyToStopAskingAsksFirst() async throws {
      let source = TestSource(.everyday, isDeaf: true)
      let desk = await made(source)
      desk.open(.item("item-38"))
      try await say(.cancel, about: .item("item-38"), at: desk)
      let keys = try await Keys(desk)
      try await keys.press("k", [.command, .shift])
      #expect(desk.core.confirmation?.what == .giveUp)
      #expect(await source.notes.count == 1)
      try await keys.press("\r", .command)
      try await Self.until { await source.notes.isEmpty }
    }

    /// The smallest window with the largest words. The queue at the side has no room there.
    private static let (smallest, largest) = (CGSize(width: 760, height: 520), DynamicTypeSize.accessibility5)

    @Test func escapeLeavesAPageOnWhichNothingCanBeSent() async throws {
      let desk = await made(TestSource(.everyday))
      await desk.queue.refresh()
      for place in [Desk.Place.item("item-30"), .ticket("LIB-51"), .ticket("LIB-45")] {
        desk.open(place)
        #expect(desk.answer(place) == nil)
        let keys = try await Keys(desk, Self.largest, size: Self.smallest)
        try await keys.press("\u{1b}")
        #expect(desk.place == nil)
        keys.window.close()
      }
    }

    @Test func theCodeIsNotShownAndItsFieldIsOnceAllWasRead() async throws {
      let cases: [(DynamicTypeSize, CGSize, opensQueue: Bool)] = [
        (.large, CGSize(width: 1_180, height: 900), false), (.xxxLarge, Self.smallest, true), (Self.largest, Self.smallest, false),
        (Self.largest, Self.smallest, true),
      ]
      for (text, size, opensQueue) in cases {
        let desk = await made(TestSource(.code))
        _ = try await opened(desk)
        let keys = try await Keys(desk, text, size: size)
        try await keys.press("a", [.command, .shift])
        try await Self.until { desk.core.confirmation?.readiness == .ready(needsCode: true) }
        // The queue at the side takes half of the smallest window when the owner opens it.
        if opensQueue {
          let sides = try #require(keys.sides)
          if sides.splitViewItems[0].isCollapsed { sides.toggleSidebar(nil) }
          try await Self.until { !sides.splitViewItems[0].isCollapsed }
        }
        try await Task.sleep(for: .milliseconds(200))
        // Why: beside the field the smallest window had no room for what has to be read first.
        var pages = 0
        while desk.core.confirmation?.isRead == false, pages < 80 {
          #expect(keys.fields.isEmpty)
          try await keys.press(Keys.down, .command)
          try await Task.sleep(for: .milliseconds(60))
          pages += 1
        }
        #expect(desk.core.confirmation?.isRead == true && (text < .accessibility1 || pages > 1), "\(pages) pages")
        try await Self.until { keys.fields.count == 1 }
        keys.window.layoutIfNeeded()
        let field = keys.fields[0]
        #expect(field is NSSecureTextField)
        let content = try #require(keys.window.contentView)
        #expect(content.bounds.contains(field.convert(field.bounds, to: content)))
        // What scrolls can be out of sight.
        #expect(field.enclosingScrollView == nil)
        keys.window.close()
      }
    }

    @Test func choosingABoardCardOpensItsPage() async throws {
      let source = TestSource(.everyday)
      // Leave one started ticket without an item.
      await source.set { $0.edit = { if $0.ticket == "LIB-40" { $0.ticket = "LIB-70" } } }
      let desk = await made(source)
      let keys = try await Keys(BoardPage(desk: desk))
      defer { keys.window.close() }
      func choose(_ key: TicketKey, opens place: Desk.Place) async throws {
        desk.page = .board
        desk.openCard(key)
        #expect(desk.page == .needsYou && desk.place == place)
      }
      try await Self.until { desk.boardPlace.picture?.cells["LIB-51"] != nil }
      try await choose("LIB-38", opens: .item("item-38"))
      try await choose("LIB-41", opens: .approval("approval-41"))

      try await choose("LIB-51", opens: .ticket("LIB-51"))
      try await choose("LIB-40", opens: .ticket("LIB-40"))
      #expect(await source.calls == [.board: 1, .queue: 1])
    }

    /// What a key does that is no shortcut: it goes to what has the focus.
    private func strike(_ key: Int, _ code: UInt16, in window: NSWindow) throws {
      let sign = String(try #require(UnicodeScalar(key)))
      let event = try #require(
        NSEvent.keyEvent(
          with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber,
          context: nil, characters: sign, charactersIgnoringModifiers: sign, isARepeat: false, keyCode: code))
      window.sendEvent(event)
    }

    /// In a wide window, which shows the picture, and in a narrow one, which shows the list.
    @Test(arguments: [CGSize(width: 1_180, height: 600), CGSize(width: 900, height: 600)])
    func theArrowsChooseACardReturnOpensItAndClosingComesBackToIt(_ size: CGSize) async throws {
      let desk = await made(.everyday)
      desk.page = .board
      let keys = try await Keys(desk, size: size)
      defer { keys.window.close() }
      let place = desk.boardPlace
      try await Self.until { place.picture?.rows.isEmpty == false }
      let order = try #require(place.model.scene?.displayedOrder)
      func walk(to key: TicketKey, isUp: Bool = false) async throws {
        try await Self.until {
          if place.model.selection != key {
            try strike(isUp ? NSUpArrowFunctionKey : NSDownArrowFunctionKey, isUp ? 126 : 125, in: keys.window)
          }
          return place.model.selection == key
        }
      }
      // Down to the end of the first column, which is longer than the window.
      for key in order.prefix(7) { try await walk(to: key) }
      #expect(desk.page == .board && desk.place == nil)
      let isPicture = size.width > 1_000
      if isPicture { try await Self.until { place.top > 0 } }
      // One step up needs no scrolling, so the place is not only what the card would ask for.
      try await walk(to: order[5], isUp: true)
      let top = place.top

      try strike(13, 36, in: keys.window)
      try await Self.until { desk.place != nil }
      #expect(desk.page == .needsYou)
      try await keys.press("\u{1b}")
      #expect(desk.page == .board && desk.place == nil && place.model.selection == order[5])
      if isPicture { try await Self.until { place.top == top } }
      // The keys work at once, from the same card on.
      try await walk(to: order[6])
    }

    @Test func closingLeadsToThePageAnEntryWasOpenedFrom() async throws {
      let desk = await made(.everyday)
      desk.open(.item("item-38"), from: .needsYou)
      desk.leave()
      #expect(desk.page == .needsYou)
      desk.open(.item("item-41"), from: .board)
      // A link on the page of an entry is no new beginning.
      desk.open(.approval("approval-41"))
      desk.leave()
      #expect(desk.page == .board && desk.place == nil)
    }

    @Test func aColumnWithoutACardIsOnlyCounted() async throws {
      let desk = await made(.everyday)
      await desk.queue.refresh()
      let projection = BoardProjection.make(board: desk.board.state, queue: desk.queue.state, now: .now)
      let picture = BoardPicture(projection, width: 1_140, scale: 1)
      #expect(picture.columns == [.needsYou, .inProgress, .ready, .waiting])
      #expect(picture.elsewhere.contains("Waiting further: 0"))
      #expect(picture.size.width <= 1_140 && picture.cells.count == projection.cardsByID.count)
    }

    @Test func theBarSaysThatTheChangeWasNotOpenedUntilItWas() async throws {
      let desk = await made(.everyday)
      let place = Desk.Place.approval(try await opened(desk).id)
      #expect(desk.hasUnreadChange(place))
      let keys = try await Keys(desk)
      defer { keys.window.close() }
      try await keys.press("d", .command)
      #expect(!desk.hasUnreadChange(place))
      desk.leave()
      _ = try await opened(desk)
      #expect(!desk.hasUnreadChange(place))
    }

    @Test func theStoredChangeScrollsOnItsOwnAboveTheAnswer() async throws {
      let desk = await made(TestSource(.everyday))
      _ = try await opened(desk)
      let keys = try await Keys(desk)
      defer { keys.window.close() }
      try await keys.press("d", .command)
      func change(in view: NSView) -> NSTableView? {
        if let table = view as? NSTableView, table.accessibilityLabel() == "Change" { return table }
        return view.subviews.lazy.compactMap(change).first
      }
      let content = try #require(keys.window.contentView)
      try await Self.until { change(in: content)?.numberOfRows ?? 0 > 0 }
      let table = try #require(change(in: content))
      let scroll = try #require(table.enclosingScrollView)
      #expect(scroll.enclosingScrollView == nil)
      #expect(scroll.contentSize.height > 0 && table.bounds.height > scroll.contentSize.height)
      // The raw change has a direction character. Rebuilding it from the displayed lines would lose that warning.
      let hasWarning = (0..<table.numberOfRows).contains { row in
        let label = table.view(atColumn: 0, row: row, makeIfNecessary: true)?.accessibilityLabel() ?? ""
        return label.contains("with characters written out") && label.contains("\\u{202e}")
      }
      #expect(hasWarning)
      try await keys.press("j", [.command, .shift])
      try await Self.until { !keys.fields.isEmpty }
      keys.window.layoutIfNeeded()
      let field = try #require(keys.fields.first)
      #expect(content.bounds.contains(field.convert(field.bounds, to: content)))
      #expect(!field.convert(field.bounds, to: content).intersects(scroll.convert(scroll.bounds, to: content)))
    }

    // MARK: Sign-in

    @Test func returnSignsInAndAFailedSignInPromisesNoOtherTry() async throws {
      let settings = try #require(UserDefaults(suiteName: "sign-in-\(UUID().uuidString)"))
      let session = FactorySession(logins: NoLogins(), settings: settings, folder: .temporaryDirectory)
      // A window that is not on the screen counts as in the background, where the gate itself starts nothing.
      let running = Task { await session.run() }
      defer { running.cancel() }
      let keys = try await Keys(FactoryGate(session) { _ in Text("In") })
      try await keys.type("http://127.0.0.1:9", into: 0)
      try await keys.type("made-up", into: 1)
      try await keys.press("\r")
      var problem: FactorySession.SignInProblem?
      try await Self.until {
        if case .signedOut(let found?) = session.state { problem = found }
        return problem != nil
      }
      #expect(problem == .source(.offline))
      #expect(problem?.text.contains("keeps trying") == false)
    }
  }

  /// A device that keeps no login.
  struct NoLogins: LoginStore {
    func token(for _: URL) -> String? { nil }
    func keep(_: String, for _: URL) {}
    func forget(_: URL) {}
  }
#endif
