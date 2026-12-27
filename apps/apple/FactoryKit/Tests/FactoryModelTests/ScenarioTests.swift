// The made-up factory is in no release build.
#if DEBUG
import Foundation
import Synchronization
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

@MainActor private func opened(_ scenario: Scenario, _ id: ApprovalID = Fixtures.critical) async throws -> FactoryDesk {
  try await opened(StandInSource(scenario, pace: quick), .approval(id))
}
/// A desk that has read all and shows this.
@MainActor private func opened(_ source: any FactorySource, _ subject: FactoryDesk.Subject) async throws -> FactoryDesk {
  let desk = FactoryDesk(source)
  await desk.board.refresh()
  await desk.queue.refresh()
  try #require(desk.open(subject))
  if case .approval(let id) = subject { await desk.approval(id)?.card.refresh() }
  return desk
}
/// As it is right now.
private func revision(of key: TicketKey, _ source: StandInSource) async -> String? {
  if case .text(let text) = try? await source.text(of: key) { text.revision } else { nil }
}
extension FactoryDesk {
  fileprivate var critical: ApprovalController { approval(Fixtures.critical)! }
  /// Confirms something and says yes to it.
  @discardableResult
  fileprivate func say(_ kind: FactoryCommand.Kind, about subject: Subject = .approval(Fixtures.critical), _ words: String = "")
    async throws -> Bool
  {
    confirm(.command(kind), about: subject)
    let id = try #require(confirmation?.id)
    try #require(await until { self.confirmation?.readiness != .asking })
    hasShownAll(id)
    return await carryOut(id, words)
  }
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
  let desk = try await opened(.everyday)
  let subject = FactoryDesk.Subject.approval(Fixtures.critical)
  #expect(desk.offers(subject) == [.approve, .reject])
  #expect(desk.critical.card.state.value?.warnings.isEmpty == false)
  desk.confirm(.command(.approve), about: subject)
  let id = try #require(desk.confirmation?.id)
  // Why: without the factory's question nothing was confirmed.
  #expect(await !desk.carryOut(id))
  #expect(desk.critical.command.state == .ready && desk.confirmation?.id == id)
  #expect(await until { desk.confirmation?.readiness == .ready(needsCode: false) })
  // Why: a yes to warnings that were never on the screen is no yes. What was read for another confirmation doesn't count.
  desk.hasShownAll(UUID())
  #expect(await !desk.carryOut(id))
  desk.hasShownAll(id)
  #expect(await desk.carryOut(id))
  #expect(desk.critical.standing == .decided)
}

@MainActor @Test func aWrongCodeIsRefusedAndTheNextOneTaken() async throws {
  let desk = try await opened(.code)
  #expect(try await !desk.say(.approve))
  #expect(desk.critical.command.state == .ready)
  try await desk.say(.approve, "000000")
  guard case .refused(_, .wrongCode) = desk.critical.command.state else {
    Issue.record("\(desk.critical.command.state)")
    return
  }
  await desk.critical.command.dismiss()
  try await desk.say(.approve, " 123456\n")
  #expect(desk.critical.standing == .decided)
  await desk.critical.command.dismiss()
  #expect(!String(reflecting: desk.critical.command.done).contains("123456"))
}

/// Why: what is open on a screen must not be decided after it became something else.
@MainActor @Test(arguments: [
  (Scenario.decidedElsewhere, ApprovalController.Standing.closedElsewhere(.approved)), (.changedWhileOpen, .changed),
])
func aRequestThatMovesOnCanNotBeDecided(_ scenario: Scenario, _ standing: ApprovalController.Standing) async throws {
  let desk = try await opened(scenario)
  let running = Task { await desk.critical.run() }
  defer { running.cancel() }
  #expect(await until { desk.critical.standing == standing })
  #expect(!desk.critical.canApprove && !desk.critical.canReject)
}

/// Why: the request is gone because of the lost command itself. Calling that somebody else's decision is untrue.
@MainActor @Test func aLostAnswerIsFoundAgain() async throws {
  let desk = try await opened(.answerLost)
  try await desk.say(.reject, "Not now")
  #expect(desk.critical.card.state.value == nil)
  guard case .unresolved(_, .notKnown) = desk.critical.command.state else {
    Issue.record("\(desk.critical.command.state)")
    return
  }
  #expect(desk.critical.standing == .unsettled)
  let running = Task { await desk.critical.run() }
  defer { running.cancel() }
  #expect(await until { desk.critical.standing == .decided })
}

@MainActor @Test func ofTwoDecisionsAtOnceOneWins() async throws {
  let source = StandInSource(.accepted, pace: quick)
  let subject = FactoryDesk.Subject.approval(Fixtures.critical)
  let (first, second) = (try await opened(source, subject), try await opened(source, subject))
  try await first.say(.reject, "No")
  try await second.say(.reject, "No")
  #expect(first.critical.standing == .unsettled)
  guard case .refused(_, .decidedElsewhere) = second.critical.command.state else {
    Issue.record("\(second.critical.command.state)")
    return
  }
  let beaten = try await opened(.otherDeviceWins)
  try await beaten.say(.reject, "No")
  let running = Task { await beaten.critical.run() }
  defer { running.cancel() }
  #expect(await until { if case .refused(_, .decidedElsewhere) = beaten.critical.command.state { true } else { false } })
  #expect(await until { beaten.critical.standing == .closedElsewhere(.approved) })
}

/// Why: the factory has one item of a project open at a time, and refuses a start until that has ended.
@MainActor @Test func anOpenItemHoldsUpTheNextStart() async throws {
  let source = StandInSource(.nothingOpen, pace: quick)
  let (board, queue) = (ScreenController<Board>.board(source), ScreenController<TicketQueue>.queue(source))
  let commands = CommandController(source)
  /// As the desk sends it.
  func start(_ key: TicketKey) async -> Bool {
    let action = FactoryCommand.Action.start(
      key, seen: queue.state.value?.answer?.tickets.first { $0.key == key }, revision: await revision(of: key, source))
    guard commands.offers(action, board, queue) else { return false }
    await commands.send(action)
    return true
  }
  #expect(commands.startHold(of: "LIB-51", board, queue) == .notCurrent)
  await board.refresh()
  await queue.refresh()
  #expect(commands.startHold(of: "LIB-51", board, queue) == nil)
  #expect(commands.startHold(of: "LIB-40", board, queue) == .started)
  #expect(commands.startHold(of: "LIB-48", board, queue) == .waitsFor(["LIB-40"]))
  #expect(commands.startHold(of: "LIB-99", board, queue) == .notListed)
  #expect(await start("LIB-51"))
  await commands.dismiss()
  await board.refresh()
  let hold = commands.startHold(of: "LIB-52", board, queue)
  guard case .openWork(let items) = hold else {
    Issue.record("\(String(describing: hold))")
    return
  }
  #expect(items.map(\.ticket) == ["LIB-51"] && hold?.text.contains("LIB-51") == true)
  #expect(await !start("LIB-52"))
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

/// Why: the example said that a withdrawn approval had shipped nothing, and showed its pull request.
@MainActor @Test func aWithdrawnExampleIsAskedAgain() async throws {
  let desk = try await opened(.everyday)
  let item = try #require(desk.critical.listed?.item)
  func shown() -> WorkItem? { desk.board.state.value?.item(item) }
  let digest = desk.critical.digest
  #expect(try await desk.say(.approve))
  await desk.critical.command.dismiss()
  await desk.board.refresh()
  #expect(shown()?.pullRequest == PullRequest.none)
  #expect(try await desk.say(.withdraw))
  await desk.board.refresh()
  let next = try #require(shown()?.approvals.first)
  #expect(next.id != Fixtures.critical && next.digest != digest && next.isDecidable)
  // The time in which the first one could be taken back is over by then. Nothing is done under it.
  try await Task.sleep(for: .seconds(1))
  await desk.board.refresh()
  #expect(shown()?.pullRequest == PullRequest.none && shown()?.approvals == [next])
  #expect(desk.open(.approval(next.id)))
  await desk.approval(next.id)?.card.refresh()
  #expect(desk.offers(.approval(next.id)) == [.approve, .reject])
}

/// Why: after a quarter of an hour no example ticket could be started any more, whatever one pressed.
@Test func theExampleTrackerAnswersAgain() async throws {
  let clock = Mutex(Date())
  let source = StandInSource(.nothingOpen, pace: quick, now: { clock.withLock { $0 } })
  let first = try #require(try await source.queue(.whenOld).answer?.at)
  clock.withLock { $0 += 60 }
  #expect(try await source.queue(.whenOld).answer?.at == first)
  clock.withLock { $0 += 20 * 60 }
  #expect(try await source.queue(.whenOld).answer?.at == clock.withLock { $0 })
}

/// Why: what was shown is one stopped run, and somebody else may have let it go on since.
@MainActor @Test func anItemsCommandIsAboutWhatWasShown() async throws {
  let source = StandInSource(.everyday, pace: quick)
  let (board, queue) = (ScreenController<Board>.board(source), ScreenController<TicketQueue>.queue(source))
  await board.refresh()
  let commands = CommandController(source, about: .item("item-35"))
  let seen = try #require(board.state.value?.item("item-35")?.record.version)
  #expect(commands.offers(.resume("item-35", seen: seen), board, queue))
  #expect(commands.offers(.cancel("item-35", seen: seen, reason: nil), board, queue))
  #expect(!commands.offers(.resume("item-35", seen: nil), board, queue))
  // The same offer for another stopped run is another offer.
  let other = ItemVersion(revision: seen.revision, stoppedRuns: ["run-other"])
  #expect(!commands.offers(.resume("item-35", seen: other), board, queue))
}

/// Why: the agents do what the ticket says, and the owner had seen only its title. It can also change after that.
@MainActor @Test func aTicketIsStartedOnlyWithTheTextThatWasRead() async throws {
  let ticket = FactoryDesk.Subject.ticket("LIB-51")
  let desk = try await opened(StandInSource(.ticketChanges, pace: quick), ticket)
  desk.confirm(.command(.start), about: ticket)
  let first = try #require(desk.confirmation?.id)
  // Nothing is read before the text is here, whatever a screen says.
  desk.hasShownAll(first)
  #expect(await !desk.carryOut(first) && desk.confirmation?.isRead == false)
  #expect(await until { desk.confirmation?.text != nil })
  #expect(await !desk.carryOut(first) && desk.command(ticket)?.state == .ready)
  desk.hasShownAll(first)
  #expect(await desk.carryOut(first))

  // It says something else by now, so that is asked anew.
  #expect(await until { desk.confirmation?.text != nil })
  let second = try #require(desk.confirmation)
  #expect(second.id != first && !second.isRead && desk.command(ticket)?.state == .ready)
  let said = second.changes.joined(separator: "\n")
  #expect(said.contains("Nothing was started") && said.contains("\"Show it on the map and in the list.\""))
  #expect(said.contains("on the page of the library.\"") && said.contains("Comment 2 is new"))
  #expect(!said.contains("calendar"))
  desk.hasShownAll(second.id)
  #expect(await desk.carryOut(second.id))
  guard case .done = desk.command(ticket)?.state else {
    Issue.record("\(String(describing: desk.command(ticket)?.state))")
    return
  }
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
  #expect(commands.offers(.start("LIB-51", seen: ticket, revision: nil), board, queue))
  #expect(!commands.offers(.start("LIB-51", seen: earlier, revision: nil), board, queue))
  #expect(!commands.offers(.start("LIB-51", seen: nil, revision: nil), board, queue))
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
  let paths = files.compactMap { $0.split(separator: "\t").last }
  #expect(change.isComplete && paths.count == change.fileCount && paths == paths.sorted())
  let ids = String(decoding: bytes, as: UTF8.self).split(separator: "\n").filter { $0.hasPrefix("index ") }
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
  await commands.send(.start("LIB-51", seen: ticket, revision: revision(of: "LIB-51", source)))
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
    #expect(try await opened(.changeUnreadable, id).offers(.approval(id)) == [.reject])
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
  #expect(change?.isComplete == true && change?.fileCount == 41)
  #expect(bytes.count { $0 == 10 } == 20_000)
  // A debug build takes a fraction of a second.
  #expect(took < .seconds(5))
  print("20,000 lines: \(took)")
}
#endif
