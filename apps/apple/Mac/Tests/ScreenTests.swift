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
  @testable import FactoryMacScreens

  /// One after another: they share the main thread, and some of them count on time.
  @Suite(.serialized) struct Screens {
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

    /// The made-up factory, in which a test can change something. Like the real one it keeps a note of each command until
    /// it is told to forget it.
    private actor TestSource: FactorySource {
      nonisolated let inner: StandInSource
      nonisolated let kinds: Set<FactoryCommand.Kind>
      /// No command gets an answer, and there is never a receipt.
      nonisolated let isDeaf: Bool
      nonisolated let problem: SourceProblem?
      private(set) var sent: [FactoryCommand] = []
      private(set) var notes: [FactoryCommand]
      private(set) var reads: [String: Int] = [:]
      private(set) var mostQuestionsAtOnce = 0
      private var questions = 0
      var canForget = true
      var isCardSilent = false
      var newDigest: Digest?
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

      func board() async throws(SourceProblem) -> Board {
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
        reads["approval", default: 0] += 1
        if isCardSilent { throw .noAnswer }
        return try await inner.approval(id)
      }
      func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
        reads["detail", default: 0] += 1
        return try await inner.detail(of: item)
      }
      func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
        reads["queue", default: 0] += 1
        return editQueue(try await inner.queue(refresh))
      }
      nonisolated func changes() -> AsyncStream<Void> { inner.changes() }
      nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { kinds.contains(kind) }
      func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
        questions += 1
        mostQuestionsAtOnce = max(mostQuestionsAtOnce, questions)
        try? await Task.sleep(for: .milliseconds(200))
        questions -= 1
        return .yes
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
    /// Confirms something and says yes to it.
    private func say(_ kind: FactoryCommand.Kind, about place: Desk.Place, _ words: String = "", at desk: Desk)
      async throws
    {
      desk.confirm(.command(kind), about: place)
      if kind == .approve { try await prepared(desk) }
      await desk.carryOut(words)
    }
    private func prepared(_ desk: Desk) async throws {
      for _ in 0..<200 where desk.confirming?.isPrepared != true { try await Task.sleep(for: .milliseconds(10)) }
      try #require(desk.confirming?.isPrepared == true)
    }
    private func first(_ desk: Desk, _ offer: ItemAction) throws -> Desk.Place {
      .item(try #require(desk.board.state.value?.items.first { $0.status.offers.contains(offer) }).id)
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
      let desk = await made(TestSource(.changedWhileOpen, isDeaf: true))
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
      desk.confirm(.giveUp, about: .approval(id))
      await desk.carryOut()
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
      await desk.openAnew(decision)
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

    @Test func theBoardSaysWhichTicketsCanStart() async throws {
      func groups(_ desk: Desk) async throws -> [String: [String]] {
        await desk.board.refresh()
        await desk.queue.refresh()
        let all = BoardGroup.all(try #require(desk.board.state.value), desk.queue.state.value, hold: desk.hold)
        #expect(Set(all.flatMap(\.rows).map(\.id)).count == all.flatMap(\.rows).count)
        return Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0.rows.map(\.key)) })
      }
      // All work has ended. The ticket of a cancelled item can be tried again, and that item stays below.
      let source = TestSource(.nothingOpen)
      let desk = await made(source)
      let free = try await groups(desk)
      #expect(free["Can start"] == ["LIB-51", "LIB-52", "LIB-44"])
      #expect(free["Held up"] == ["LIB-48", "LIB-45", "LIB-47"])
      let ended = try #require(free["Ended"]?.first)
      await source.set {
        $0.editQueue = { queue in
          let again = TicketQueue.Ticket(
            key: TicketKey(ended), title: "Once more", url: nil, isStarted: false, priority: .known(.low),
            createdAt: .now, isReady: true, dependsOn: [])
          return TicketQueue(
            answer: .init(at: .now, tickets: [again], isComplete: true), failure: nil, isAsking: false,
            canRefreshFrom: nil)
        }
      }
      let again = try await groups(desk)
      #expect(again["Can start"] == [ended])
      #expect(again["Ended"]?.contains(ended) == true)

      // A tracker that doesn't answer lets nothing start, and says so without its own code.
      await source.set {
        $0.editQueue = {
          TicketQueue(
            answer: $0.answer, failure: .init(at: .now, reason: "rate_limited"), isAsking: false, canRefreshFrom: nil)
        }
      }
      #expect(try await groups(desk)["Can start"] == nil)
      let silent = try #require(desk.queue.state.value)
      let note = try #require(trackerNote(silent, hold: desk.hold))
      #expect(!note.contains("rate_limited"))
      #expect(trackerNote(silent) { _ in nil }?.contains("rate_limited") == false)

      // Open work holds up the next ticket.
      let busy = await made(.everyday)
      let waiting = try await groups(busy)
      #expect(waiting["Can start"] == nil)
      #expect(waiting["Can't start now"] == ["LIB-51", "LIB-52", "LIB-44"])
      #expect(waiting["Held up"]?.contains("LIB-45") == true)
      #expect(busy.hold(on: "LIB-51")?.isGeneral == true)
      busy.open(.ticket("LIB-51"))
      #expect(busy.answer(.ticket("LIB-51")) == nil)
    }

    @Test func aLongTitleIsWholeInLargeWords() {
      func height(_ view: some View) -> CGFloat {
        NSHostingView(rootView: view.frame(width: 400).environment(\.dynamicTypeSize, .accessibility3)).fittingSize
          .height
      }
      func queueRow(_ words: Int) -> some View {
        QueueRow(
          tone: .info, title: Array(repeating: "library", count: words).joined(separator: " "), state: "", detail: nil)
      }
      func boardLine(_ words: Int) -> some View {
        BoardLine(
          row: .init(
            id: "", key: "", title: Array(repeating: "library", count: words).joined(separator: " "), state: "",
            tone: .info, detail: "", place: .ticket("LIB-1")))
      }
      #expect(height(queueRow(40)) > height(queueRow(20)))
      #expect(height(boardLine(40)) > height(boardLine(20)))
    }

    @Test func aFileThatBecameALinkIsOneFile() {
      let text = """
        diff --git a/x b/x
        deleted file mode 100644
        --- a/x
        +++ /dev/null
        @@ -1 +0,0 @@
        -old
        diff --git a/x b/x
        new file mode 120000
        --- /dev/null
        +++ b/x
        @@ -0,0 +1 @@
        +y

        """
      let change = Change(commit: "c", digest: "d", bytes: Data(text.utf8))
      #expect(change.files.count == 2)
      #expect(change.inShort.hasPrefix("1 file,"))
    }

    @Test func aFileHeaderIsNoRemovedLine() throws {
      let text = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- old\n+new\n"
      let change = Change(commit: "c", digest: "d", bytes: Data(text.utf8))
      #expect(
        change.lines.map { FactoryDiffLine($0).kind }.prefix(6) == [.hunk, .hunk, .hunk, .hunk, .removed, .added])
      #expect(FactoryDiffLine(change.lines[4]).content == "-- old")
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
      desk.confirm(.command(.cancel), about: place)
      await desk.board.refresh()
      #expect(desk.isConfirmationValid)
      // Another run of the same item was stopped. Its offers are the same.
      await source.set { $0.edit = { if $0.id == id { $0.facts.stage = "review" } } }
      await desk.board.refresh()
      #expect(kinds(desk.answer(place)).contains(.cancel))
      await desk.carryOut("No longer needed")
      #expect(await source.sent.isEmpty)
      #expect(desk.confirming == nil)
      #expect(desk.note?.contains("has changed") == true)

      let next = TestSource(.nothingOpen)
      let free = await made(next)
      await free.queue.refresh()
      free.open(.ticket("LIB-44"))
      free.confirm(.command(.start), about: .ticket("LIB-44"))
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
      try await Task.sleep(for: .milliseconds(200))
      keys.window.close()
      #expect(free.confirming == nil)
      #expect(await next.sent.isEmpty)
      #expect(free.note?.contains("has changed") == true)
    }

    @Test func givingUpAsksFirstAndSaysWhenItCannotForget() async throws {
      let source = TestSource(.everyday, isDeaf: true)
      let desk = await made(source)
      let place = try first(desk, .cancel)
      desk.open(place)
      try await say(.cancel, about: place, at: desk)
      #expect(desk.answer(place)?.offers == [.ask, .giveUp])
      desk.confirm(.giveUp, about: place)
      #expect(await source.notes.count == 1)
      let text = Asking(givingUp: desk.command(place)?.state.command?.action).consequence
      #expect(text.contains("End item") && text.contains("doesn't cancel"))
      await source.set { $0.canForget = false }
      await desk.carryOut()
      #expect(desk.note?.contains("can't stop asking") == true)
      #expect(desk.command(place)?.state.isUnsettled == true)
      await source.set { $0.canForget = true }
      desk.confirm(.giveUp, about: place)
      await desk.carryOut()
      #expect(await source.notes.isEmpty)
      #expect(desk.command(place)?.state == .ready)
    }

    @Test func anUnreadResultIsNotGivenToAChangedRequest() async throws {
      let source = TestSource(.refused)
      let desk = await made(source)
      let decision = try await opened(desk)
      let place = Desk.Place.approval(decision.summary.id)
      try await say(.reject, about: place, "Not now", at: desk)
      await source.set { $0.newDigest = "changed" }
      await desk.board.refresh()
      desk.leave()
      desk.open(place)
      #expect(desk.decision(decision.summary.id) === decision)
      #expect(desk.answer(place)?.title == "Your answer was not carried out")
      desk.understood(place)
      desk.open(place)
      #expect(desk.decision(decision.summary.id)?.summary.digest == "changed")

      // A receipt from before the start of the app says that it is about something else.
      let old = FactoryCommand(.reject(decision.summary.id, digest: "earlier", reason: ""))
      let next = await made(TestSource(.everyday, isDeaf: true, notes: [old]))
      let reopened = try await opened(next)
      await reopened.controller.command.ask()
      #expect(next.answer(place)?.text.hasPrefix("It was about what this asked before.") == true)
    }

    @Test func eachConfirmationWaitsForItsOwnQuestion() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.approval(try await opened(desk).summary.id)
      desk.confirm(.command(.approve), about: place)
      try await Task.sleep(for: .milliseconds(50))
      desk.goBack()
      desk.confirm(.command(.approve), about: place)
      // The first question has its answer by now. It says nothing about the second.
      try await Task.sleep(for: .milliseconds(230))
      #expect(desk.confirming?.isPrepared == false)
      await desk.carryOut()
      #expect(await source.mostQuestionsAtOnce == 1)
    }

    @Test func theConfirmationNamesWhatIsDoneAndWhere() async throws {
      let decision = try await opened(await made(.everyday))
      let card = try #require(decision.controller.card.state.value)
      #expect(card.inShort.count == 3)
      let merge = try #require(card.inShort.last)
      for part in ["merging the pull request", "example/library-map", "main", "7be24a5a3f60", "checks have passed"] {
        #expect(merge.contains(part))
      }
      #expect(card.warningsInShort.contains("Critical: It changes how somebody signs in."))
      #expect(card.warningsInShort.contains { $0.contains("totp-check") })
      #expect(Asking(.withdraw, canTakeBack: true).consequence.contains("only you can approve"))
    }

    @Test func anApprovalStaysInReachUntilACardSaysWhetherItCanBeTakenBack() async throws {
      let source = TestSource(.everyday, pace: 0.2)
      let desk = await made(source)
      let decision = try await opened(desk)
      let place = Desk.Place.approval(decision.summary.id)
      await source.set { $0.isCardSilent = true }
      try await say(.approve, about: place, at: desk)
      // First the owner reads how it ended.
      #expect(desk.answer(place)?.offers == [.understood])
      #expect(await source.notes.count == 1)
      desk.understood(place)
      desk.leave()
      try await Task.sleep(for: .milliseconds(100))
      #expect(await source.notes.isEmpty)
      #expect(desk.sent.map(\.place) == [place])
      await source.set { $0.isCardSilent = false }
      let following = Task { await desk.follow() }
      try await Task.sleep(for: .milliseconds(300))
      following.cancel()
      desk.open(place)
      #expect(kinds(desk.answer(place)) == [.withdraw])
      try await say(.withdraw, about: place, at: desk)
      #expect(desk.answer(place)?.title == "You took the approval back")
      desk.understood(place)
      desk.leave()
      try await Task.sleep(for: .milliseconds(200))
      desk.open(.item("item-38"))
      #expect(desk.sent.isEmpty)
    }

    @Test func aCardIsReadOnlyWhileItCanSaySomethingNew() async throws {
      for kind in [FactoryCommand.Kind.reject, .approve] {
        let source = TestSource(.everyday, pace: 0.05)
        let desk = await made(source)
        let decision = try await opened(desk)
        let place = Desk.Place.approval(decision.summary.id)
        try await say(kind, about: place, kind == .reject ? "Not now" : "", at: desk)
        desk.leave()
        #expect(desk.sent.map(\.state) == [kind == .reject ? "You rejected this" : "You approved this"])
        try await expectNoCardRead(source, desk)
        guard kind == .reject else { continue }

        // Read, and still opened behind the board.
        desk.open(place)
        desk.understood(place)
        desk.page = .board
        try await Task.sleep(for: .milliseconds(200))
        try await expectNoCardRead(source, desk)
      }
    }
    private func expectNoCardRead(_ source: TestSource, _ desk: Desk) async throws {
      let before = await source.reads["approval"]
      let following = Task { await desk.follow() }
      try await Task.sleep(for: .milliseconds(200))
      following.cancel()
      #expect(await source.reads["approval"] == before)
    }

    @Test func aClosedPageLeavesNothingBehind() async throws {
      let desk = await made(.everyday)
      _ = try await opened(desk)
      for item in desk.board.state.value?.items ?? [] { desk.open(.item(item.id)) }
      #expect(desk.decisions.isEmpty)
      #expect(desk.errands.count == 1)
    }

    @Test func anItemOffersWhatTheFactoryListsAndNothingWhenThatIsOld() async throws {
      let desk = await made(.goesOffline, pace: 0.3)
      // What the pages say about these made-up items, not what the code works out.
      let expected: [ItemID: Set<FactoryCommand.Kind>] = [
        "item-35": [.resume, .cancel], "item-38": [.cancel], "item-40": [], "item-31": [],
      ]
      for (id, offered) in expected {
        desk.open(.item(id))
        #expect(kinds(desk.answer(.item(id))) == offered, "\(id)")
      }
      desk.open(.item("item-35"))
      desk.confirm(.command(.resume), about: .item("item-35"))
      try await Task.sleep(for: .milliseconds(3_500))
      await desk.board.refresh()
      #expect(desk.answer(.item("item-35")) == nil)
      desk.checkConfirmation()
      #expect(desk.confirming == nil)
      #expect(desk.note?.contains("not offered any more") == true)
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
      try await Task.sleep(for: .milliseconds(300))
      await desk.board.refresh()
      #expect(desk.board.state.value?.item("item-38")?.status.attention == .cancelled)
    }

    @Test func aStartedTicketKeepsItsPage() async throws {
      let desk = await made(.nothingOpen)
      await desk.queue.refresh()
      desk.open(.ticket("LIB-51"))
      try await say(.start, about: .ticket("LIB-51"), at: desk)
      #expect(desk.answer(.ticket("LIB-51"))?.title == "The factory has taken this ticket")
      #expect(desk.listed("LIB-51") == nil)
      #expect(desk.ticket("LIB-51")?.title == "Warn when a library is closed for repairs")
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
      let following = Task { await desk.follow() }
      try await Task.sleep(for: .milliseconds(1_800))
      following.cancel()
      #expect(desk.sent.map(\.state) == ["The factory ends this item"])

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
      await desk.command(place)?.ask()
      #expect(desk.answer(place)?.offers == [.ask])
      let decision = try await opened(desk)
      await decision.controller.command.ask()
      #expect(Answer(decision.controller).offers == [.ask])
    }

    @Test func askingAgainReadsAllThatIsShown() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      await desk.queue.refresh()
      func reads(at place: Desk.Place) async -> Set<String> {
        desk.open(place)
        let before = await source.reads
        await desk.refresh()
        let after = await source.reads
        return Set(after.filter { $1 > before[$0] ?? 0 }.keys)
      }
      #expect(await reads(at: .approval("approval-41")) == ["approval", "detail"])
      #expect(await reads(at: .item("item-38")) == ["detail"])
      #expect(await reads(at: .ticket("LIB-51")) == ["queue"])
    }

    @Test func whoeverHasGoneElsewhereIsNotTakenBack() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let decision = try await opened(desk)
      await source.set { $0.newDigest = "changed" }
      let opening = Task { await desk.openAnew(decision) }
      await Task.yield()
      desk.open(.item("item-38"))
      await opening.value
      #expect(desk.place == .item("item-38"))
      desk.open(.approval(decision.summary.id))
      #expect(desk.decision(decision.summary.id)?.summary.digest == "changed")
    }

    // MARK: Keys

    /// Presses keys in a window that is never on the screen. The keyboard of this Mac is not touched.
    private static let down = "\u{F701}"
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
            keyCode: key == "\r" ? 36 : key == "\u{1b}" ? 53 : key == Screens.down ? 125 : 0))
        let isTaken = window.performKeyEquivalent(with: event)
        try await Task.sleep(for: .milliseconds(200))
        return isTaken
      }
    }

    private func fields(_ view: NSView?) -> [NSTextField] {
      guard let view else { return [] }
      return ((view as? NSTextField).map { $0.isEditable ? [$0] : [] } ?? []) + view.subviews.flatMap(fields)
    }
    private func type(_ text: String, into field: NSTextField, of keys: Keys) async throws {
      #expect(keys.window.makeFirstResponder(field))
      let editor = try #require(field.currentEditor() as? NSTextView)
      editor.insertText(text, replacementRange: editor.selectedRange())
      try await Task.sleep(for: .milliseconds(100))
    }

    @Test func eachCommandNeedsASecondKeyAndEscapeSendsNothing() async throws {
      let steps: [(Scenario, Desk.Place, String, String)] = [
        (.everyday, .approval("approval-41"), "a", "You approved this"),
        (.everyday, .approval("approval-41"), "b", "You took the approval back"),
        (.everyday, .item("item-35"), "g", "The factory lets the work go on"),
        (.everyday, .item("item-38"), "e", "The factory ends this item"),
        (.nothingOpen, .ticket("LIB-51"), "s", "The factory has taken this ticket"),
      ]
      let (work, free) = (TestSource(.everyday, pace: 0.3), TestSource(.nothingOpen, pace: 0.3))
      let desks = [Scenario.everyday: (work, await made(work)), .nothingOpen: (free, await made(free))]
      for (scenario, place, key, end) in steps {
        let (source, desk) = try #require(desks[scenario])
        await desk.queue.refresh()
        desk.open(place)
        let keys = try await Keys(desk)
        try await Task.sleep(for: .milliseconds(200))
        let count = await source.sent.count
        #expect(try await keys.press(key, [.command, .shift]), "\(key)")
        try await keys.press("\u{1b}")
        #expect(await source.sent.count == count, "\(key)")
        #expect(desk.place == place)
        try await keys.press(key, [.command, .shift])
        try await Task.sleep(for: .milliseconds(400))
        try await keys.press("\r", .command)
        #expect(await source.sent.count == count + 1, "\(key)")
        #expect(desk.answer(place)?.title == end)
        try await keys.press("\r")
        #expect(desk.command(place)?.state == .ready, "\(key)")
        keys.window.close()
      }
    }

    @Test func aRejectionNeedsAReasonAndIsSentWithTheKeys() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.approval(try await opened(desk).summary.id)
      let keys = try await Keys(desk)
      #expect(try await keys.press("j", [.command, .shift]))
      try await keys.press("\r", .command)
      #expect(await source.sent.isEmpty)
      let reasonField = try #require(fields(keys.window.contentView).first)
      try await type("Not like this", into: reasonField, of: keys)
      try await keys.press("\r", .command)
      guard case .reject(_, _, let reason) = await source.sent.first?.action else {
        Issue.record("nothing was rejected")
        return
      }
      #expect(reason == "Not like this")
      #expect(desk.answer(place)?.title == "You rejected this")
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
      #expect(try await keys.press("k", [.command, .shift]))
      #expect(await source.notes.count == 1)
      try await keys.press("\r", .command)
      #expect(await source.notes.isEmpty)
    }

    @Test func theCodeIsNotShown() async throws {
      let desk = await made(.code)
      _ = try await opened(desk)
      let keys = try await Keys(desk)
      try await keys.press("a", [.command, .shift])
      try await Task.sleep(for: .milliseconds(200))
      #expect(fields(keys.window.contentView).map { $0 is NSSecureTextField } == [true])
    }

    @Test func aTicketIsReachedAndOpenedWithTheKeysAlone() async throws {
      let desk = await made(.nothingOpen)
      await desk.queue.refresh()
      desk.page = .board
      let rows = BoardGroup.all(try #require(desk.board.state.value), desk.queue.state.value, hold: desk.hold).flatMap(
        \.rows)
      let ticket = try #require(rows.first { if case .ticket = $0.place { true } else { false } })
      let keys = try await Keys(desk)
      for _ in 0...(try #require(rows.firstIndex(of: ticket))) { try await keys.press(Self.down, .command) }
      #expect(desk.place == nil)
      try await keys.press("\r", .command)
      #expect(desk.place == ticket.place)
      #expect(desk.page == .needsYou)
    }

    // MARK: Sign-in

    @Test func returnSignsInAndAFailedSignInPromisesNoOtherTry() async throws {
      let settings = try #require(UserDefaults(suiteName: "sign-in-\(UUID().uuidString)"))
      let session = FactorySession(logins: NoLogins(), settings: settings, folder: .temporaryDirectory)
      // A window that is not on the screen counts as in the background, where the gate itself starts nothing.
      let running = Task { await session.run() }
      defer { running.cancel() }
      let keys = try await Keys(FactoryGate(session) { _ in Text("In") })
      let found = fields(keys.window.contentView)
      try #require(found.count == 2)
      try await type("http://127.0.0.1:9", into: found[0], of: keys)
      try await type("made-up", into: found[1], of: keys)
      #expect(try await keys.press("\r"))
      try await Task.sleep(for: .milliseconds(500))
      guard case .signedOut(let problem?) = session.state else {
        Issue.record("\(session.state)")
        return
      }
      #expect(problem == .source(.offline))
      #expect(!problem.text.contains("keeps trying"))
    }
  }

  /// A device that keeps no login.
  struct NoLogins: LoginStore {
    func token(for _: URL) -> String? { nil }
    func keep(_: String, for _: URL) {}
    func forget(_: URL) {}
  }
#endif
