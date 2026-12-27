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

  /// One after another: they share the main thread. None counts on time: they wait for what can be seen.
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

    /// The made-up factory, in which a test can change something and hold back an answer. Like the real one it keeps a note
    /// of each command until it is told to forget it. It gives a sign only when a test wants one.
    private actor TestSource: FactorySource {
      enum Call: Hashable { case board, approval, detail, queue, question }
      nonisolated let inner: StandInSource
      nonisolated let kinds: Set<FactoryCommand.Kind>
      /// No command gets an answer, and there is never a receipt.
      nonisolated let isDeaf: Bool
      nonisolated let problem: SourceProblem?
      private(set) var sent: [FactoryCommand] = []
      private(set) var notes: [FactoryCommand]
      private(set) var calls: [Call: Int] = [:]
      private(set) var waiting: [Call: [CheckedContinuation<Void, Never>]] = [:]
      private(set) var mostQuestionsAtOnce = 0
      private var held: Set<Call> = []
      private var questions = 0
      var canForget = true
      var isCardSilent = false
      var isOffline = false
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
      func hold(_ call: Call) { held.insert(call) }
      /// Lets the oldest one go on, or all and those that follow.
      func release(_ call: Call, all: Bool = true) {
        if all { held.remove(call) }
        for _ in 0..<(all ? waiting[call]?.count ?? 0 : 1) { waiting[call]?.removeFirst().resume() }
      }
      func isWaiting(_ call: Call, _ count: Int = 1) -> Bool { waiting[call]?.count ?? 0 == count }

      private func pass(_ call: Call) async throws(SourceProblem) {
        calls[call, default: 0] += 1
        if held.contains(call) { await withCheckedContinuation { waiting[call, default: []].append($0) } }
        if isOffline { throw .offline }
      }
      func board() async throws(SourceProblem) -> Board {
        try await pass(.board)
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
      nonisolated func changes() -> AsyncStream<Void> { AsyncStream { _ in } }
      nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { kinds.contains(kind) }
      func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
        questions += 1
        mostQuestionsAtOnce = max(mostQuestionsAtOnce, questions)
        defer { questions -= 1 }
        try await pass(.question)
        return try await inner.question(for: approval, digest: digest)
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
    /// Gives everything that is under way many turns. Only for what must not happen: too few of them never fail a test.
    private func turns(_ source: TestSource) async {
      for _ in 0..<200 {
        await Task.yield()
        _ = await source.sent
      }
    }
    /// Confirms something and says yes to it.
    private func say(_ kind: FactoryCommand.Kind, about place: Desk.Place, _ words: String = "", at desk: Desk)
      async throws
    {
      desk.confirm(.command(kind), about: place)
      guard let id = desk.confirming?.id else { return }
      try await Self.until { desk.confirming?.isPrepared != false }
      await desk.carryOut(id, words)
    }
    /// Says yes to what is being confirmed.
    private func yes(_ desk: Desk, _ words: String = "") async throws {
      await desk.carryOut(try #require(desk.confirming?.id), words)
    }
    private func first(_ desk: Desk, _ offer: ItemAction) throws -> Desk.Place {
      .item(try #require(desk.board.state.value?.items.first { $0.status.offers.contains(offer) }).id)
    }

    @Test func aLostAnswerIsNoSuccessAndBringsNoSecondOne() async throws {
      let desk = await made(TestSource(.everyday, isDeaf: true))
      let decision = try await opened(desk)
      await decision.controller.prepare()
      await decision.controller.approve()
      let answer = Answer(decision.controller)
      #expect(answer.tone == .attention)
      #expect(answer.offers == [.ask, .giveUp])

      // Whoever leaves and comes back finds the same answer, though the request is gone from the list.
      desk.leave()
      await desk.board.refresh()
      #expect(desk.sent.map(\.place) == [.approval(decision.id)])
      desk.open(.approval(decision.id))
      #expect(desk.decision(decision.id) === decision)
    }

    @Test func anUnsettledAnswerSurvivesAChangedRequest() async throws {
      let source = TestSource(.everyday, isDeaf: true)
      let desk = await made(source)
      let decision = try await opened(desk)
      let id = decision.id
      await decision.controller.prepare()
      await decision.controller.approve()
      await source.set { $0.newDigest = "changed" }
      await desk.board.refresh()
      desk.open(.approval(id))
      #expect(desk.decision(id) === decision)
      #expect(Answer(decision.controller).offers == [.ask, .giveUp])

      // Only the owner ends the waiting, and then has to read what is asked now.
      desk.confirm(.giveUp, about: .approval(id))
      try await yes(desk)
      #expect(Answer(decision.controller).offers == [.openAnew])
    }

    @Test func anOldRequestOffersNoAnswer() async throws {
      let source = TestSource(.everyday)
      let decision = try await opened(await made(source))
      #expect(Answer(decision.controller).offers == [.command(.approve), .command(.reject)])
      await source.set { $0.isOffline = true }
      await decision.controller.card.refresh()
      #expect(Answer(decision.controller).offers.isEmpty)
    }

    @Test func aChangeThatCannotBeReadCannotBeApproved() async throws {
      let decision = try await opened(await made(.changeUnreadable))
      #expect(Answer(decision.controller).offers == [.command(.reject)])
    }

    @Test func aChangedRequestHasToBeOpenedAnew() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let decision = try await opened(desk)
      await source.set { $0.newDigest = "changed" }
      await decision.controller.card.refresh()
      #expect(Answer(decision.controller).offers == [.openAnew])
      await desk.openAnew(decision)
      let next = try #require(desk.decision(decision.id))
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
      try await yes(desk, "No longer needed")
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
      try await Self.until { free.confirming == nil }
      keys.window.close()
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
      try await yes(desk)
      #expect(desk.note?.contains("can't stop asking") == true)
      #expect(desk.command(place)?.state.isUnsettled == true)
      await source.set { $0.canForget = true }
      desk.confirm(.giveUp, about: place)
      try await yes(desk)
      #expect(await source.notes.isEmpty)
      #expect(desk.command(place)?.state == .ready)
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
      #expect(desk.decision(decision.id) === decision)
      #expect(desk.answer(place)?.title == "Your answer was not carried out")
      desk.understood(place)
      desk.open(place)
      #expect(desk.decision(decision.id)?.controller.digest == "changed")

      // A receipt from before the start of the app says that it is about something else.
      let old = FactoryCommand(.reject(decision.id, digest: "earlier", reason: ""))
      let next = await made(TestSource(.everyday, isDeaf: true, notes: [old]))
      let reopened = try await opened(next)
      await reopened.controller.command.ask()
      #expect(next.answer(place)?.text.hasPrefix("It was about what this asked before.") == true)
    }

    /// The item and the ticket have changed at the factory, and nothing on this device knows it.
    @Test func whatChangedUnseenIsNotDone() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.item("item-35")
      let seen = try #require(desk.board.state.value?.item("item-35")?.record.version)
      desk.open(place)
      desk.confirm(.command(.cancel), about: place)
      _ = try await source.inner.send(FactoryCommand(.resume("item-35", seen: seen)))
      #expect(desk.isConfirmationValid)
      try await yes(desk)
      #expect(await source.sent.map(\.action) == [.cancel("item-35", seen: seen, reason: nil)])
      #expect(desk.answer(place)?.title == "Your request was not carried out")
      #expect(desk.answer(place)?.text.contains("has changed since it was shown") == true)
      #expect(desk.board.state.value?.item("item-35")?.status.attention == .working)

      let next = TestSource(.nothingOpen)
      let free = await made(next)
      await free.queue.refresh()
      let ticket = try #require(free.listed("LIB-51"))
      free.open(.ticket("LIB-51"))
      free.confirm(.command(.start), about: .ticket("LIB-51"))
      _ = try await next.inner.send(FactoryCommand(.start("LIB-51", seen: ticket)))
      try await yes(free)
      #expect(await next.sent.map(\.action) == [.start("LIB-51", seen: ticket)])
      #expect(free.answer(.ticket("LIB-51"))?.text.contains("has changed since it was shown") == true)
    }

    @Test func aYesCountsOnlyForItsOwnConfirmation() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let decision = try await opened(desk)
      let place = Desk.Place.approval(decision.id)
      await source.hold(.question)
      desk.confirm(.command(.approve), about: place)
      let first = try #require(desk.confirming?.id)
      try await Self.until { await source.isWaiting(.question) }
      desk.goBack()
      desk.confirm(.command(.approve), about: place)
      let second = try #require(desk.confirming?.id)
      // The first question gets its answer. The second is asked only then, and waits.
      await source.release(.question, all: false)
      try await Self.until { await source.calls[.question] == 2 }
      #expect(desk.confirming?.isPrepared == false)
      await desk.carryOut(first)
      await desk.carryOut(second)
      #expect(desk.confirming?.id == second)
      #expect(await source.sent.isEmpty)
      await source.release(.question)
      try await Self.until { desk.confirming?.isPrepared == true }
      await desk.carryOut(first)
      #expect(await source.sent.isEmpty)
      await desk.carryOut(second)
      #expect(await source.sent.count == 1)
    }

    @Test func aRequestHasOneQuestionAtATimeWhereverTheOwnerGoes() async throws {
      let source = TestSource(.everyday)
      let desk = await made(source)
      let place = Desk.Place.approval(try await opened(desk).id)
      await source.hold(.question)
      desk.confirm(.command(.approve), about: place)
      try await Self.until { await source.isWaiting(.question) }
      desk.open(.item("item-38"))
      _ = try await opened(desk)
      desk.confirm(.command(.approve), about: place)
      await turns(source)
      await source.release(.question)
      try await Self.until { desk.confirming?.isPrepared == true }
      #expect(await source.calls[.question] == 2)
      #expect(await source.mostQuestionsAtOnce == 1)
    }

    @Test func theConfirmationNamesWhatIsDoneAndWhere() throws {
      func card(_ would: [String]) -> ApprovalCard {
        // As the real factory gives them: the target names the pull request, and the revisions are commits.
        ApprovalCard(
          id: "a", digest: "d", title: "", end: nil, isDecidable: true,
          critical: .critical([.init(rule: "sign_in", reason: "It changes a login.", subjects: [], subjectCount: 0)]),
          would: would.joined(separator: "\n"), isUntrusted: true,
          steps: [
            .init(
              id: "merge", action: "merging the pull request", target: "code-host example/map#118",
              revision: "51aa7e90",
              commit: "7be24a5a3f60c8d2", conditions: ["all required checks have passed, head: 7be24a5a3f60"])
          ], evidence: [], change: .none)
      }
      let real = card([
        "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it. It is in:",
        "  the branch \"work/lib-7\"", "If that must not happen, reject this change. It would also:",
        "Do these steps, each at most once:",
        "1. Push commit 7be24a5a3f60 to the branch \"work/lib-7\" of example/map.",
        "2. Update pull request #118 into \"main\".", "3. Merge it into \"main\" at 51aa7e90 (method: squash).",
        "Checks before the merge: these must pass: \"unit\".", "Checks now: failed.",
      ])
      let said = real.inShort.joined(separator: "\n")
      for part in ["example/map", "work/lib-7", "#118 into \"main\"", "method: squash", "must pass: \"unit\""] {
        #expect(said.contains(part), "\(part)")
      }
      let warnings = real.warningsInShort
      #expect(warnings.first == "Critical: It changes a login.")
      for part in ["PUBLISH THE TICKET'S CODE", "work/lib-7", "Checks now: failed"] {
        #expect(warnings.contains { $0.contains(part) }, "\(part)")
      }
      // A request in another form still says what it can.
      #expect(
        card([]).inShort == [
          "1. merging the pull request: code-host example/map#118, 51aa7e90, commit 7be24a5a3f60, if all required checks have passed, head: 7be24a5a3f60"
        ])
      #expect(Asking(.withdraw, canTakeBack: true).consequence.contains("only you can approve"))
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
      desk.understood(place)
      desk.leave()
      try await Self.until { await source.notes.isEmpty }
      #expect(desk.sent.map(\.place) == [place])
      await source.set { $0.isCardSilent = false }
      await desk.followOnce()
      desk.open(place)
      #expect(kinds(desk.answer(place)) == [.withdraw])
      try await say(.withdraw, about: place, at: desk)
      #expect(desk.answer(place)?.title == "You took the approval back")
      desk.understood(place)
      desk.leave()
      try await Self.until {
        await desk.followOnce()
        return desk.sent.isEmpty
      }
    }

    @Test func anApprovalFromBeforeTheStartCanStillBeTakenBack() async throws {
      let source = TestSource(.everyday, pace: 0.5)
      let before = await made(source)
      let decision = try await opened(before)
      let place = Desk.Place.approval(decision.id)
      try await say(.approve, about: place, at: before)

      // The app ends before the owner has read it, and starts again. The factory no longer lists the request.
      let desk = await made(source)
      #expect(desk.board.state.value?.approvals.contains { $0.id == decision.id } == false)
      let following = Task { await desk.follow() }
      defer { following.cancel() }
      try await Self.until { desk.sent.map(\.title) == ["Ask for a second factor before a change of address"] }
      // The banner above the screens has its own OK, and it takes the note away.
      let note = try #require(await source.notes.first)
      #expect(await source.forget(note))
      desk.open(place)
      #expect(desk.answer(place)?.title == "You approved this")
      desk.understood(place)
      desk.leave()
      try await Self.until { desk.decision(decision.id)?.controller.canWithdraw == true }
      desk.open(place)
      try await say(.withdraw, about: place, at: desk)
      #expect(desk.answer(place)?.title == "You took the approval back")
    }

    @Test func aCardIsReadOnlyWhileItCanSaySomethingNew() async throws {
      for kind in [FactoryCommand.Kind.reject, .approve] {
        let source = TestSource(.everyday, pace: 0.5)
        let desk = await made(source)
        let decision = try await opened(desk)
        let place = Desk.Place.approval(decision.id)
        try await say(kind, about: place, kind == .reject ? "Not now" : "", at: desk)
        desk.leave()
        #expect(desk.sent.map(\.state) == [kind == .reject ? "You rejected this" : "You approved this"])
        var read = await source.calls[.approval]
        await desk.followOnce()
        #expect(await source.calls[.approval] == read)
        guard kind == .reject else { continue }

        // Read, and still opened behind the board.
        desk.open(place)
        desk.understood(place)
        desk.page = .board
        try await Self.until { await source.calls[.approval] != read && !decision.controller.card.isAsking }
        read = await source.calls[.approval]
        await desk.followOnce()
        #expect(await source.calls[.approval] == read)
      }
    }

    @Test func aClosedPageLeavesNothingBehind() async throws {
      let desk = await made(.everyday)
      _ = try await opened(desk)
      for item in desk.board.state.value?.items ?? [] { desk.open(.item(item.id)) }
      #expect(desk.decisions.isEmpty)
      #expect(desk.errands.count == 1)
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
      desk.confirm(.command(.resume), about: .item("item-35"))
      await source.set { $0.isOffline = true }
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
      #expect(desk.decision(decision.id)?.controller.digest == "changed")
    }

    // MARK: Keys

    private static let down = "\u{F701}"
    /// What the desk says at one moment. A view that has it has been drawn with all of it.
    private struct Moment: Equatable {
      let page: Desk.Page
      let place: Desk.Place?
      let confirming: FactoryMacScreens.Confirmation?
      let answer: Answer?
      init(_ desk: Desk) {
        (page, place, confirming) = (desk.page, desk.place, desk.confirming)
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
            keyCode: key == "\r" ? 36 : key == "\u{1b}" ? 53 : key == Screens.down ? 125 : 0))
        return window.performKeyEquivalent(with: event)
      }
      /// Presses until something takes it, which happens once.
      func press(
        _ key: String, _ modifiers: NSEvent.ModifierFlags = [], _ location: SourceLocation = #_sourceLocation
      ) async throws {
        try await Screens.until(location) { try await tryKey(key, modifiers) }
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
        #expect(desk.confirming != nil)
        try await keys.press("\u{1b}")
        #expect(desk.confirming == nil && desk.place == place, "\(key)")
        #expect(await source.sent.count == count, "\(key)")
        try await keys.press(key, [.command, .shift])
        try await keys.press("\r", .command)
        try await Self.until { desk.answer(place)?.title == end }
        #expect(await source.sent.count == count + 1, "\(key)")
        try await keys.press("\r")
        #expect(desk.command(place)?.state == .ready, "\(key)")
        keys.window.close()
      }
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
      #expect(desk.confirming?.what == .giveUp)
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

    @Test func theCodeIsNotShownAndItsFieldAlwaysIs() async throws {
      for (text, size) in [(DynamicTypeSize.large, CGSize(width: 1_180, height: 900)), (Self.largest, Self.smallest)] {
        let desk = await made(TestSource(.code))
        _ = try await opened(desk)
        let keys = try await Keys(desk, text, size: size)
        try await keys.press("a", [.command, .shift])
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
