// The app's target holds this folder too. Only the package next to it defines this.
#if SCREEN_TESTS
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import Foundation
  import Testing

  @testable import FactoryMac

  /// The made-up factory, a hundred times faster.
  private func desk(_ scenario: Scenario, pace: Double = 0.01) async -> Desk {
    let desk = Desk(StandInSource(scenario, pace: pace))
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

  @Test func aLostAnswerIsNoSuccessAndCanOnlyBeSentAgain() async throws {
    let desk = await desk(.answerLost)
    let decision = try await opened(desk)
    await decision.controller.prepare()
    await decision.controller.approve()
    let answer = Answer(decision.controller)
    #expect(answer.tone == .attention)
    #expect(answer.offers == [.sendAgain])

    // Whoever leaves and comes back finds the same answer, not a way to give a second one.
    desk.leave()
    await desk.board.refresh()
    #expect(desk.unsettled.map(\.summary.id) == [decision.summary.id])
    desk.open(.approval(decision.summary.id))
    #expect(desk.decision(decision.summary.id) === decision)
  }

  @Test func anOldRequestOffersNoAnswer() async throws {
    let decision = try await opened(await desk(.goesOffline, pace: 0.1))
    #expect(Answer(decision.controller).offers == [.approve, .reject])
    try await Task.sleep(for: .milliseconds(1_200))
    await decision.controller.card.refresh()
    #expect(Answer(decision.controller).offers.isEmpty)
  }

  @Test func aChangeThatCannotBeReadCannotBeApproved() async throws {
    let decision = try await opened(await desk(.changeUnreadable))
    #expect(Answer(decision.controller).offers == [.reject])
  }

  @Test func aChangedRequestHasToBeOpenedAnew() async throws {
    let desk = await desk(.changedWhileOpen)
    let decision = try await opened(desk)
    try await Task.sleep(for: .milliseconds(300))
    await decision.controller.card.refresh()
    #expect(Answer(decision.controller).offers == [.openAnew])
    await desk.openAnew(decision.summary.id)
    let next = try #require(desk.decision(decision.summary.id))
    await next.controller.card.refresh()
    #expect(Answer(next.controller).offers == [.approve, .reject])
  }

  @Test func onlyAFreshAndCompleteAnswerSaysThatNobodyIsNeeded() async {
    let calm = await desk(.nobodyNeeded).board.state
    #expect(headline(calm) == "Nobody is needed")
    var old = calm
    old.apply(.problem(.offline))
    #expect(headline(old) == "Nobody was needed")
    #expect(await !desk(.inboxUnknown).board.state.value!.nobodyIsNeeded)
  }

  @Test func theBoardShowsATicketOnceAndSaysWhatHoldsItUp() async throws {
    let desk = await desk(.everyday)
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
#endif
