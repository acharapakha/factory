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
  (Scenario.decidedElsewhere, ApprovalController.Standing.closedElsewhere(.approved)), (.changedWhileOpen, .changed),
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
  #expect(await until { beaten.standing == .closedElsewhere(.approved) })
}

@MainActor @Test func anApprovalCanBeTakenBack() async throws {
  let screen = try await opened(.everyday)
  await screen.card.refresh()
  #expect(!screen.canWithdraw)
  await screen.prepare()
  await screen.approve()
  // Why: taking it back must not wipe away how the approval ended before the owner has seen it.
  let approved = screen.command.state
  #expect(screen.standing == .decided && !screen.canWithdraw)
  #expect(await !screen.withdraw())
  #expect(screen.command.state == approved)
  screen.command.dismiss()
  #expect(screen.standing == .closedElsewhere(.approved) && screen.canWithdraw)
  #expect(await screen.withdraw())
  if case .done(let last) = screen.command.state { #expect(last.action.kind == .withdraw) } else { Issue.record("Not done") }
  #expect(!screen.canWithdraw)
}

/// Why: a confirmation can stand open while the request moves on, and the question's answer can come too late.
@MainActor @Test func aConfirmationHoldsOnlyWhileItIsOffered() async throws {
  let screen = try await opened(.code)
  await screen.card.refresh()
  let (id, digest) = (screen.id, screen.digest)
  #expect(!screen.offers(.approve(id, digest: digest, code: "123456")))
  await screen.prepare()
  #expect(screen.offers(.approve(id, digest: digest, code: "123456")))
  #expect(!screen.offers(.approve(id, digest: digest, code: nil)))
  #expect(!screen.offers(.approve(id, digest: "other", code: "123456")))
  #expect(screen.offers(.reject(id, digest: digest, reason: "No")) && !screen.offers(.withdraw(id, digest: digest)))
  let late = try await opened(.everyday)
  await late.card.refresh()
  let asking = Task { await late.prepare() }
  await Task.yield()
  await late.command.send(.reject(late.id, digest: "other", reason: "No"))
  await asking.value
  #expect(!late.canApprove && late.question == nil)
}

/// Why: a yes to an earlier question would else stand in for the one that never got an answer.
@MainActor @Test func aQuestionFromBeforeAnswersForNoOther() async throws {
  let source = StandInSource(.everyday, pace: quick)
  let board = ScreenController<Board>.board(source)
  await board.refresh()
  let listed = try #require(board.state.value?.approvals.first)
  let screen = ApprovalController(listed, board: board, source)
  await screen.card.refresh()
  await screen.prepare()
  #expect(screen.question == .yes)
  // Somebody else closes it, and nothing here has asked since.
  _ = try await source.send(FactoryCommand(.reject(listed.id, digest: listed.digest, reason: "No")))
  await screen.prepare()
  #expect(screen.question == nil && screen.questionProblem == .gone)
  #expect(await !screen.approve())
}

/// Why: the factory has one item of a project open at a time, and refuses a start until that has ended.
@MainActor @Test func anOpenItemHoldsUpTheNextStart() async throws {
  let source = StandInSource(.nothingOpen, pace: quick)
  let (board, queue) = (ScreenController<Board>.board(source), ScreenController<TicketQueue>.queue(source))
  let commands = CommandController(source)
  #expect(commands.startHold(of: "LIB-51", board, queue) == .notCurrent)
  await board.refresh()
  await queue.refresh()
  #expect(commands.startHold(of: "LIB-51", board, queue) == nil)
  #expect(commands.startHold(of: "LIB-40", board, queue) == .started)
  #expect(commands.startHold(of: "LIB-48", board, queue) == .waitsFor(["LIB-40"]))
  #expect(commands.startHold(of: "LIB-99", board, queue) == .notListed)
  #expect(await commands.send(start(queue, "LIB-51"), board, queue))
  commands.dismiss()
  await board.refresh()
  let hold = commands.startHold(of: "LIB-52", board, queue)
  guard case .openWork(let items) = hold else {
    Issue.record("\(String(describing: hold))")
    return
  }
  #expect(items.map(\.ticket) == ["LIB-51"] && hold?.text.contains("LIB-51") == true)
  #expect(await !commands.send(start(queue, "LIB-52"), board, queue))
  #expect(commands.state == .ready)
  // Why: delivered work is open until it is closed, although nobody is at work on it.
  #expect(try await StandInSource(.everyday, pace: quick).board().openWork.contains { $0.ticket == "LIB-31" })
}

/// Why: the factory passes on an old answer of the tracker as its own new one. A ticket on it may be long gone.
@MainActor @Test func aStartNeedsACurrentAnswerOfTheTracker() async throws {
  let source = StandInSource(.nothingOpen, pace: quick)
  let (board, answer) = (try await source.board(), try #require(try await source.queue(.now).answer))
  let now = Date()
  func hold(boardAt: Date, queueAt: Date, askedAt: Date, _ failure: TicketQueue.Failure? = nil) -> StartHold? {
    let queue = TicketQueue(
      answer: .init(at: askedAt, tickets: answer.tickets, isComplete: true), failure: failure, isAsking: false,
      canRefreshFrom: nil)
    return .now("LIB-51", .fresh(board, readAt: boardAt), .fresh(queue, readAt: queueAt), at: now)
  }
  #expect(hold(boardAt: now, queueAt: now, askedAt: now - 11 * 60) == nil)
  #expect(hold(boardAt: now, queueAt: now, askedAt: now - 13 * 60) == .trackerSilent(nil))
  let failure = TicketQueue.Failure(at: now, reason: "timeout")
  #expect(hold(boardAt: now, queueAt: now, askedAt: now, failure) == .trackerSilent(failure))
  #expect(hold(boardAt: now - 61, queueAt: now, askedAt: now) == .notCurrent)
  #expect(hold(boardAt: now, queueAt: now - 61, askedAt: now) == .notCurrent)
}

/// What a screen sends for what it shows now.
@MainActor private func start(_ queue: ScreenController<TicketQueue>, _ key: TicketKey) -> FactoryCommand.Action {
  .start(key, seen: queue.state.value?.answer?.tickets.first { $0.key == key })
}
@MainActor private func version(_ board: ScreenController<Board>, _ id: ItemID) -> ItemVersion? {
  board.state.value?.item(id)?.record.version
}

/// Why: a sheet that was opened for a stopped run must not end the work that somebody else has let go on since.
@MainActor @Test func anItemsCommandIsCheckedAgainWhenItIsSent() async throws {
  let source = StandInSource(.everyday, pace: quick)
  let (board, queue) = (ScreenController<Board>.board(source), ScreenController<TicketQueue>.queue(source))
  await board.refresh()
  let commands = CommandController(source, about: .item("item-35"))
  let seen = version(board, "item-35")
  let (resume, cancel) = (
    FactoryCommand.Action.resume("item-35", seen: seen), FactoryCommand.Action.cancel("item-35", seen: seen, reason: nil)
  )
  #expect(commands.offers(resume, board, queue) && commands.offers(cancel, board, queue))
  #expect(!commands.offers(.resume("item-35", seen: nil), board, queue))
  // The same offer for another stopped run is another offer.
  let other = ItemVersion(revision: seen?.revision ?? "", stoppedRuns: ["run-other"])
  #expect(!commands.offers(.resume("item-35", seen: other), board, queue))
  #expect(!commands.offers(.resume("item-40", seen: version(board, "item-40")), board, queue))
  await CommandController(source).send(resume)
  // The board doesn't know it yet, and the source does.
  #expect(await commands.send(cancel, board, queue))
  guard case .refused(_, .notAsShown) = commands.state else {
    Issue.record("\(commands.state)")
    return
  }
  commands.dismiss()
  await board.refresh()
  #expect(await !commands.send(resume, board, queue))
  #expect(await !commands.send(cancel, board, queue))
  #expect(commands.state == .ready)
}

/// Why: a ticket with another title is another thing to do.
@MainActor @Test func aTicketIsStartedOnlyAsItWasSeen() async throws {
  let source = StandInSource(.nothingOpen, pace: quick)
  let (board, queue) = (ScreenController<Board>.board(source), ScreenController<TicketQueue>.queue(source))
  await board.refresh()
  await queue.refresh()
  let commands = CommandController(source)
  let ticket = try #require(queue.state.value?.answer?.tickets.first { $0.key == "LIB-51" })
  let earlier = TicketQueue.Ticket(
    key: ticket.key, title: "Something else", url: ticket.url, isStarted: false, priority: ticket.priority,
    createdAt: ticket.createdAt, isReady: true, dependsOn: [])
  #expect(commands.offers(.start("LIB-51", seen: ticket), board, queue))
  #expect(!commands.offers(.start("LIB-51", seen: earlier), board, queue))
  #expect(!commands.offers(.start("LIB-51", seen: nil), board, queue))
}

#if os(macOS)
/// Why: the view of a change knows only what Git writes, and shows all else with a warning.
@Test(arguments: [Diffs.openingHours, Diffs.secondFactor, Diffs.huge])
func theMadeUpChangesAreGits(_ bytes: Data) throws {
  let folder = URL.temporaryDirectory.appending(path: "diffs-\(UUID().uuidString)")
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: folder) }
  let patch = folder.appending(path: "patch")
  try bytes.write(to: patch)
  let (git, output) = (Process(), Pipe())
  git.executableURL = URL(filePath: "/usr/bin/git")
  git.arguments = ["apply", "--numstat", patch.path]
  git.currentDirectoryURL = folder
  git.standardOutput = output
  try git.run()
  let files = String(decoding: try output.fileHandleForReading.readToEnd() ?? Data(), as: UTF8.self).split(separator: "\n")
  git.waitUntilExit()
  let change = Diffs.change(bytes, commit: "c")
  #expect(git.terminationStatus == 0 && change.bytes == bytes)
  #expect(files.map { $0.split(separator: "\t").last.map(String.init) } == change.files.map(\.path))
  #expect(change.files.map(\.path) == change.files.map(\.path).sorted())
  let ids = change.lines.map(\.text).filter { $0.hasPrefix("index ") }
  #expect(ids.count == files.count && ids.allSatisfy { $0.contains(/^index [0-9a-f]{40}\.\.[0-9a-f]{40}( 100644)?$/) })
}
#endif

/// Why: a ticket that is started twice would have two agents at work on it.
@MainActor @Test func aTicketIsStartedOnce() async throws {
  let source = StandInSource(.nothingOpen, pace: quick)
  func startable() async throws -> [TicketKey] {
    let board = try await source.board()
    return try await source.queue(.whenOld).answer?.tickets.filter(board.canStart).map(\.key) ?? []
  }
  #expect(try await startable() == ["LIB-51", "LIB-52", "LIB-44"])
  // An item that is at work counts, also when the tracker doesn't know it yet.
  let ticket = try #require(try await source.queue(.whenOld).answer?.tickets.first { $0.key == "LIB-51" })
  let commands = CommandController(source, about: .ticket("LIB-51"))
  await commands.send(.start("LIB-51", seen: ticket))
  #expect(try await startable() == [])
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
  await commands.send(.resume("item-35", seen: nil))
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
  #expect(change?.files[1].added == 185)
  // A debug build takes a fraction of a second.
  #expect(took < .seconds(5))
  print("20,000 lines: \(took)")
}
#endif
