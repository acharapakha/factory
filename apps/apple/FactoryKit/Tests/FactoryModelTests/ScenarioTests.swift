import Foundation
import Testing

@testable import FactoryModel
@testable import FactoryStandIn

/// Waits until something is so, for at most five seconds.
@MainActor private func until(_ what: () -> Bool) async -> Bool {
  for _ in 0..<500 {
    if what() { return true }
    try? await Task.sleep(for: .milliseconds(10))
  }
  return what()
}
private let quick = 0.01

@MainActor private func opened(_ scenario: Scenario, _ id: ApprovalID = Fixtures.critical) async throws
  -> ApprovalController
{
  let source = StandInSource(scenario, pace: quick)
  let approval = try #require(try await source.board().approvals.first { $0.id == id })
  return ApprovalController(approval, source)
}

@Test func theEverydayBoardIsSorted() async throws {
  let board = try await StandInSource(.everyday, pace: quick).board()
  #expect(board.approvals.map(\.id) == [Fixtures.critical, Fixtures.harmless])
  #expect(Set(board.needsYou.map(\.id)) == ["item-38", "item-36", "item-35", "item-34"])
  #expect(board.underWay.map(\.id) == ["item-40", "item-39", "item-37", "item-33"])
  #expect(board.unknown.map(\.id) == ["item-32"])
  #expect(board.ended.first?.id == "item-31")
  #expect(!board.nobodyIsNeeded)
  #expect(try await StandInSource(.nobodyNeeded, pace: quick).board().nobodyIsNeeded)
  // Why: an inbox that can't be read may hold a request.
  let unsure = try await StandInSource(.inboxUnknown, pace: quick).board()
  #expect(!unsure.nobodyIsNeeded)
  #expect(unsure.item("item-42")?.status.attention == .unknown)
  #expect(!unsure.items.contains { $0.status.next.contains("Nobody has to do anything") })
}

@MainActor @Test func anApprovalIsReadConfirmedAndSent() async throws {
  let screen = try await opened(.everyday)
  let running = Task { await screen.run() }
  defer { running.cancel() }
  #expect(await until { screen.canApprove })
  #expect(screen.card.state.value?.warnings.isEmpty == false)
  await screen.approve()
  // Why: without the factory's question nothing was confirmed.
  #expect(screen.command.state == .ready)
  await screen.prepare()
  #expect(screen.question == .yes)
  await screen.approve()
  #expect(screen.standing == .decided)
}

@MainActor @Test func aWrongCodeIsRefusedAndTheNextOneTaken() async throws {
  let screen = try await opened(.code)
  await screen.card.refresh()
  await screen.prepare()
  await screen.approve()
  #expect(screen.command.state == .ready)
  await screen.approve(code: "000000")
  guard case .refused(_, .wrongCode) = screen.command.state else {
    Issue.record("\(screen.command.state)")
    return
  }
  screen.command.dismiss()
  await screen.prepare()
  await screen.approve(code: "123456")
  #expect(screen.standing == .decided)
}

/// Why: what is open on a screen must not be decided after it became something else.
@MainActor @Test(arguments: [
  (Scenario.decidedElsewhere, ApprovalController.Standing.closedElsewhere), (.changedWhileOpen, .changed),
])
func aRequestThatMovesOnCanNotBeDecided(_ scenario: Scenario, _ standing: ApprovalController.Standing) async throws {
  let screen = try await opened(scenario)
  let running = Task { await screen.run() }
  defer { running.cancel() }
  #expect(await until { screen.standing == standing })
  #expect(!screen.canApprove && !screen.canReject)
}

@MainActor @Test func aLostAnswerIsFoundAgain() async throws {
  let screen = try await opened(.answerLost)
  let running = Task { await screen.run() }
  defer { running.cancel() }
  #expect(await until { screen.canReject })
  await screen.reject(reason: "Not now")
  guard case .answerUnknown = screen.command.state else {
    Issue.record("\(screen.command.state)")
    return
  }
  #expect(await until { screen.standing == .decided })
}

@MainActor @Test func aCommandThatNeverLeftSaysSo() async {
  let commands = CommandController(StandInSource(.commandNotSent, pace: quick))
  await commands.send(.resume("item-35"))
  guard case .refused(_, .notSent(.offline)) = commands.state else {
    Issue.record("\(commands.state)")
    return
  }
}

@MainActor @Test func whatIsShownStaysWhenTheFactoryIsGone() async throws {
  let screen = ScreenController<Board>.board(StandInSource(.goesOffline, pace: quick))
  let running = Task { await screen.run() }
  defer { running.cancel() }
  #expect(await until { if case .stale(_, _, .offline) = screen.state { true } else { false } })
  let never = ScreenController<Board>.board(StandInSource(.offline, pace: quick))
  await never.refresh()
  #expect(never.state == .failed(.offline))
}

/// Why: nobody may approve what can't be read, but may always say no.
@MainActor @Test func aChangeThatCanNotBeReadIsNotApproved() async throws {
  for id in [Fixtures.critical, Fixtures.harmless] {
    let screen = try await opened(.changeUnreadable, id)
    await screen.card.refresh()
    #expect(!screen.canApprove && screen.canReject)
  }
}

@Test func aHugeChangeIsWholeAndQuick() async throws {
  let bytes = Diffs.huge
  let clock = ContinuousClock()
  var change: Change?
  let took = clock.measure { change = Diffs.change(bytes, commit: "c") }
  #expect(change?.lines.count == 20_000)
  #expect(change?.files.count == 41)
  #expect(change?.files[0].added == 185)
  // A debug build takes a fraction of a second.
  #expect(took < .seconds(5))
  print("20,000 lines: \(took)")
}
