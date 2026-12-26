// The made-up factory is in no release build.
#if DEBUG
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
  try await opened(StandInSource(scenario, pace: quick), id)
}
@MainActor private func opened(_ source: StandInSource, _ id: ApprovalID = Fixtures.critical) async throws
  -> ApprovalController
{
  let board = ScreenController<Board>.board(source)
  await board.refresh()
  return ApprovalController(try #require(board.state.value?.approvals.first { $0.id == id }), board: board, source)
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

/// Why: the request is gone because of the lost command itself. Calling that somebody else's decision is untrue.
@MainActor @Test func aLostAnswerIsFoundAgain() async throws {
  let screen = try await opened(.answerLost)
  await screen.card.refresh()
  await screen.reject(reason: "Not now")
  #expect(screen.card.state.value == nil)
  guard case .unresolved(_, .notKnown) = screen.command.state else {
    Issue.record("\(screen.command.state)")
    return
  }
  #expect(screen.standing == .unsettled)
  let running = Task { await screen.run() }
  defer { running.cancel() }
  #expect(await until { screen.standing == .decided })
}

@MainActor @Test func ofTwoDecisionsAtOnceOneWins() async throws {
  let source = StandInSource(.accepted, pace: quick)
  let (first, second) = (try await opened(source), try await opened(source))
  await first.card.refresh()
  await second.card.refresh()
  await first.reject(reason: "No")
  await second.reject(reason: "No")
  #expect(first.standing == .unsettled)
  guard case .refused(_, .decidedElsewhere) = second.command.state else {
    Issue.record("\(second.command.state)")
    return
  }
  let beaten = try await opened(.otherDeviceWins)
  await beaten.card.refresh()
  await beaten.reject(reason: "No")
  let running = Task { await beaten.run() }
  defer { running.cancel() }
  #expect(await until { if case .refused(_, .decidedElsewhere) = beaten.command.state { true } else { false } })
  #expect(await until { beaten.standing == .closedElsewhere })
}

@MainActor @Test func anApprovalCanBeTakenBack() async throws {
  let screen = try await opened(.everyday)
  await screen.card.refresh()
  #expect(!screen.canWithdraw)
  await screen.prepare()
  await screen.approve()
  #expect(screen.standing == .decided && screen.canWithdraw)
  await screen.withdraw()
  if case .done(let last) = screen.command.state { #expect(last.action.kind == .withdraw) } else { Issue.record("Not done") }
  #expect(!screen.canWithdraw)
}

/// Why: a ticket that is started twice would have two agents at work on it.
@MainActor @Test func aTicketIsStartedOnce() async throws {
  let source = StandInSource(.everyday, pace: quick)
  func startable() async throws -> [TicketKey] {
    let board = try await source.board()
    return try await source.queue(.whenOld).answer?.tickets.filter(board.canStart).map(\.key) ?? []
  }
  #expect(try await startable() == ["LIB-51", "LIB-52", "LIB-44"])
  // An item that is at work counts, also when the tracker doesn't know it yet.
  let ticket = try #require(try await source.queue(.whenOld).answer?.tickets.first { $0.key == "LIB-51" })
  let commands = CommandController(source, about: .ticket("LIB-51"))
  await commands.send(.start("LIB-51"))
  #expect(try await startable() == ["LIB-52", "LIB-44"])
  #expect(try await !source.board().canStart(ticket))
}

/// Why: a decision needs the board, the card and the clock to agree. Each of them alone can be wrong or old.
@MainActor @Test func aDecisionIsOfferedOnlyWhenAllAgree() async throws {
  let source = StandInSource(.everyday, pace: quick)
  let read = try await source.board()
  let card = try await source.approval(Fixtures.critical)
  let listed = try #require(read.approvals.first { $0.id == card.id })
  let at = Date()
  func board(_ approvals: [ApprovalSummary]) -> Board {
    Board(
      project: "p", asOf: at, records: read.items.map(\.record), hasOlder: false, approvals: approvals,
      knowsAllApprovals: true)
  }
  func standing(_ board: Board, boardAt: Date, cardAt: Date, _ command: CommandState = .ready)
    -> ApprovalController.Standing
  {
    ApprovalController.standing(
      of: card.id, digest: card.digest, command: command, board: .fresh(board, readAt: boardAt),
      card: .fresh(card, readAt: cardAt), takes: true, at: at)
  }
  #expect(standing(board([listed]), boardAt: at, cardAt: at) == .open)
  #expect(standing(board([listed]), boardAt: at - 61, cardAt: at) == .notNow(.stale))
  #expect(standing(board([listed]), boardAt: at, cardAt: at - 61) == .notNow(.stale))
  #expect(standing(board([]), boardAt: at, cardAt: at) == .notNow(.notDecidable))
  let held = ApprovalSummary(
    id: listed.id, item: listed.item, title: listed.title, askedAt: listed.askedAt, critical: listed.critical,
    digest: listed.digest, isDecidable: false)
  #expect(standing(board([held]), boardAt: at, cardAt: at) == .notNow(.notDecidable))
  let sent = FactoryCommand(.reject(card.id, digest: card.digest, reason: "No"))
  #expect(standing(board([]), boardAt: at, cardAt: at, .answerUnknown(sent)) == .unsettled)
}

/// Why: "Nobody has to do anything now" is about now, and an old answer doesn't know that.
@MainActor @Test func anOldAnswerPromisesNothing() async throws {
  let screen = ScreenController<Board>.board(StandInSource(.everyday, pace: quick))
  await screen.refresh()
  let item = try #require(screen.state.value?.item("item-40"))
  let stopped = try #require(screen.state.value?.item("item-35"))
  #expect(item.status(in: screen.state) == item.status && screen.state.staleNote == nil)
  var old = screen.state
  old.apply(.problem(.offline))
  let said = item.status(in: old)
  #expect("\(item.status.now) \(item.status.next)".contains("Nobody has to do anything"))
  #expect(!"\(said.now) \(said.next)".contains("Nobody has to do anything"))
  #expect(!stopped.status.offers.isEmpty && stopped.status(in: old).offers.isEmpty)
  #expect(old.staleNote?.contains("Last known") == true)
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

/// Why: an app makes the source on its main actor, before its first window.
@MainActor @Test func aHugeChangeHoldsUpNoStart() async throws {
  let clock = ContinuousClock()
  var source: StandInSource?
  let took = clock.measure { source = StandInSource(.hugeChange, pace: quick) }
  #expect(took < .milliseconds(50))
  let card = try #require(await source?.approval(Fixtures.critical))
  guard case .shown(let change) = card.change else {
    Issue.record("The change is not shown")
    return
  }
  #expect(card.evidence.first?.digest == change.digest)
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
#endif
