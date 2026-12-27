// The made-up factory is in no release build.
#if DEBUG
import Foundation
import Observation
import Synchronization
import Testing

@testable import FactoryModel
@testable import FactoryStandIn

/// The made-up factory, in which a test holds back an answer, changes something unseen or lets an answer fail.
private actor Held: FactorySource {
  enum Call: Hashable { case question, send }
  nonisolated let inner = StandInSource(.everyday, pace: 0.01)
  nonisolated var boardReads: BoardReads { inner.boardReads }
  private(set) var sent: [FactoryCommand] = []
  private(set) var questions = 0
  private(set) var prepared: ApprovalID?
  func discardQuestion(for id: ApprovalID) async { if prepared == id { prepared = nil } }
  private var held: Set<Call> = []
  private var waiting: [Call: [CheckedContinuation<Void, Never>]] = [:]
  private var questionProblem: SourceProblem?
  private var cardProblem: SourceProblem?
  private(set) var lookups = 0
  private var sendProblem: SourceProblem?
  private var hasNewTitle = false
  private var listed: ApprovalSummary?
  /// The approved request has been acted on.
  private var isUsed = false
  var isPending = false
  var denied = false
  var incomplete = false
  var keepsNotes = false

  func set(_ change: @Sendable (isolated Held) -> Void) { change(self) }
  func failQuestion(_ problem: SourceProblem?) { questionProblem = problem }
  func failCard(_ problem: SourceProblem?) { cardProblem = problem }
  func failSend(_ problem: SourceProblem?) { sendProblem = problem }
  func rename() { hasNewTitle = true }
  func list(_ approval: ApprovalSummary) { listed = approval }
  func use() { isUsed = true }
  func hold(_ call: Call) { held.insert(call) }
  /// Lets the oldest one go on.
  func letOne(_ call: Call) { waiting[call]?.removeFirst().resume() }
  func isWaiting(_ call: Call) -> Bool { waiting[call]?.isEmpty == false }
  private func pass(_ call: Call) async {
    if held.contains(call) { await withCheckedContinuation { waiting[call, default: []].append($0) } }
  }

  func board() async throws(SourceProblem) -> Board {
    if denied { throw .gone }
    let board = try await inner.board()
    let records = board.items.map { item in
      let old = item.record
      return ItemRecord(
        id: old.id, ticket: old.ticket, title: hasNewTitle ? "Something else" : old.title, startedAt: old.startedAt,
        facts: old.facts, version: old.version)
    }
    return Board(
      project: board.project, asOf: board.asOf, records: records, hasOlder: board.hasOlder, approvals: listed.map { [$0] } ?? board.approvals,
      knowsAllApprovals: board.knowsAllApprovals)
  }
  func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
    if let cardProblem { throw cardProblem }
    if incomplete {
      let bytes = Data("diff --git a/x b/x\n".utf8)
      return Fixtures(start: .now).card(id, change: .shown(Diffs.change(bytes, commit: Fixtures.criticalCommit)))
    }
    let card = try await inner.approval(id)
    guard isUsed else { return card }
    return ApprovalCard(
      id: card.id, digest: card.digest, title: card.title, end: .used, isDecidable: false, critical: card.critical,
      would: "", isUntrusted: false, steps: [], evidence: [], change: .none)
  }
  func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail { try await inner.detail(of: item) }
  func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue { try await inner.queue(refresh) }
  func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer { try await inner.text(of: ticket) }
  nonisolated func changes() -> AsyncStream<Void> { AsyncStream { _ in } }
  nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { true }
  func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
    questions += 1
    await pass(.question)
    if let questionProblem { throw questionProblem }
    prepared = approval
    return .yes
  }
  func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
    sent.append(command)
    await pass(.send)
    if let sendProblem { return .refused(.notSent(sendProblem)) }
    if isPending { return .accepted }
    return try await inner.send(command)
  }
  func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
    lookups += 1
    return try await inner.outcome(of: command)
  }
  func unsettled() -> [FactoryCommand] { [] }
  func forget(_: FactoryCommand) -> Bool { !keepsNotes }
}

private let subject = FactoryDesk.Subject.approval(Fixtures.critical)
private let item = FactoryDesk.Subject.item("item-35")

@MainActor private func desk(_ source: Held, _ subject: FactoryDesk.Subject = subject) async throws -> FactoryDesk {
  let desk = FactoryDesk(source)
  await desk.board.refresh()
  try #require(desk.open(subject))
  if case .approval(let id) = subject { await desk.approval(id)?.card.refresh() }
  return desk
}
/// The limit is only for a test that fails.
@MainActor private func until(_ location: SourceLocation = #_sourceLocation, _ isSo: () async -> Bool) async throws {
  let end = ContinuousClock.now + .seconds(30)
  while await !isSo() {
    try #require(ContinuousClock.now < end, "It never came", sourceLocation: location)
    try await Task.sleep(for: .milliseconds(2))
  }
}
/// Says yes as soon as the factory has said how.
@MainActor private func yes(_ desk: FactoryDesk, _ kind: FactoryCommand.Kind, _ subject: FactoryDesk.Subject = subject) async throws {
  desk.confirm(.command(kind), about: subject)
  let id = try #require(desk.confirmation?.id)
  try await until { desk.confirmation?.readiness != .asking }
  desk.hasShownAll(id)
  #expect(await desk.carryOut(id, kind == .reject ? "No" : ""))
}

/// Why: between the owner's yes and the task that sends, a new board can say something else, and still offer the same.
@MainActor @Test func aYesIsForWhatTheConfirmationShowed() async throws {
  let source = Held()
  let desk = try await desk(source, item)
  desk.confirm(.command(.cancel), about: item)
  let id = try #require(desk.confirmation?.id)
  await source.rename()
  await desk.board.refresh()
  #expect(desk.offers(item).contains(.cancel))
  #expect(await !desk.carryOut(id))
  #expect(await source.sent.isEmpty)
  #expect(desk.confirmation == nil && desk.note?.contains("has changed") == true)

  // What the board doesn't know yet, the source finds. It gets what was shown.
  let seen = try #require(desk.board.state.value?.item("item-35")?.record.version)
  desk.confirm(.command(.cancel), about: item)
  _ = try await source.inner.send(FactoryCommand(.resume("item-35", seen: seen)))
  #expect(await desk.carryOut(try #require(desk.confirmation?.id)))
  #expect(await source.sent.map(\.action) == [.cancel("item-35", seen: seen, reason: nil)])
  guard case .refused(_, .notAsShown) = desk.command(item)?.state else {
    Issue.record("\(String(describing: desk.command(item)?.state))")
    return
  }
}

/// A failed read is no evidence that the request changed. A new board can still contradict the old card.
@MainActor @Test func anOldCardPausesTheSameConfirmation() async throws {
  let source = Held()
  let desk = try await desk(source)
  let approval = try #require(desk.approval(Fixtures.critical))
  desk.confirm(.command(.reject), about: subject)
  let sheet = try #require(desk.confirmation)
  await source.failCard(.offline)
  await approval.card.refresh()
  desk.checkConfirmation()
  #expect(!desk.isConfirmationValid)
  #expect(await !desk.carryOut(sheet.id, "Reason"))
  #expect(await source.sent.isEmpty)
  #expect(desk.confirmation == sheet && desk.note == nil)
  // Why: "checking" without an end told nobody that the connection was gone.
  #expect(desk.checkingProblem?.contains(SourceProblem.offline.textOnce) == true)
  await source.failCard(nil)
  await approval.card.refresh()
  #expect(desk.checkingProblem == nil && desk.isConfirmationValid && desk.confirmation == sheet)

  await source.failCard(.offline)
  await approval.card.refresh()
  let old = try #require(approval.listed)
  await source.list(ApprovalSummary(id: old.id, item: old.item, title: old.title, askedAt: old.askedAt,
    critical: old.critical, digest: "different", isDecidable: true))
  await desk.board.refresh()
  desk.checkConfirmation()
  #expect(desk.confirmation == nil && desk.note?.contains("request has changed") == true)
}

@MainActor @Test func aClosedApprovalExplainsWhyConfirmationEnded() async throws {
  let source = Held()
  let desk = try await desk(source)
  desk.confirm(.command(.reject), about: subject)
  await source.use()
  await desk.approval(Fixtures.critical)?.card.refresh()
  desk.checkConfirmation()
  #expect(desk.confirmation == nil && desk.note?.contains(ApprovalEnd.used.text) == true)
}

/// An idle sign should neither redraw the menu nor repeat a running page's receipt lookup.
@MainActor @Test func theDeskFollowsOnlyWhatThePageDoesNot() async throws {
  let source = Held()
  let desk = try await desk(source, item)
  desk.open(.ticket("LIB-51"))
  desk.open(subject)
  let changed = Mutex(false)
  withObservationTracking {
    _ = desk.outstanding
    _ = desk.ticket("LIB-51")
  } onChange: { changed.withLock { $0 = true } }
  await desk.follow()
  #expect(!changed.withLock { $0 })

  await source.set { $0.isPending = true }
  try await yes(desk, .cancel, item)
  let command = try #require(desk.command(item))
  let page = Task { await command.run() }
  try await until { await source.lookups == 1 }
  await desk.follow()
  #expect(await source.lookups == 1)
  page.cancel()
  await page.value
  await desk.follow()
  #expect(await source.lookups == 2)
}

/// Why: two questions at once replace each other at the factory, and a late one must not answer for another decision.
@MainActor @Test func aRequestHasOneQuestionAtATime() async throws {
  let source = Held()
  let desk = try await desk(source)
  await source.hold(.question)
  desk.confirm(.command(.approve), about: subject)
  let first = try #require(desk.confirmation?.id)
  try await until { await source.isWaiting(.question) }
  // The owner leaves, comes back and asks again.
  desk.close(subject)
  #expect(desk.confirmation == nil)
  #expect(desk.open(subject))
  await desk.approval(Fixtures.critical)?.card.refresh()
  desk.confirm(.command(.approve), about: subject)
  let second = try #require(desk.confirmation?.id)
  #expect(await source.questions == 1)
  await source.letOne(.question)
  try await until { await source.isWaiting(.question) }
  #expect(await source.questions == 2)
  #expect(desk.confirmation?.readiness == .asking)
  #expect(await !desk.carryOut(first))
  #expect(await !desk.carryOut(second))
  // A rejection is chosen while the second one is open.
  desk.confirm(.command(.reject), about: subject)
  let rejection = try #require(desk.confirmation)
  await source.failQuestion(.offline)
  await source.letOne(.question)
  await desk.questions[Fixtures.critical]?.task.value
  #expect(desk.questions.isEmpty)
  #expect(desk.confirmation == rejection)
  #expect(await !desk.carryOut(second, "No"))
  #expect(await !desk.carryOut(rejection.id, "  "))
  #expect(await source.sent.isEmpty)
  #expect(await desk.carryOut(rejection.id, "No"))
}

/// Why: an earlier question is gone at the factory, so a yes to it can't count any more.
@MainActor @Test func aFailedQuestionLeavesNoEarlierOne() async throws {
  let source = Held()
  let desk = try await desk(source)
  desk.confirm(.command(.approve), about: subject)
  try await until { desk.confirmation?.readiness == .ready(needsCode: false) }
  desk.goBack()
  await desk.questions[Fixtures.critical]?.task.value
  #expect(desk.questions.isEmpty)
  #expect(await source.prepared == nil)
  await source.failQuestion(.offline)
  desk.confirm(.command(.approve), about: subject)
  try await until { desk.confirmation?.readiness == .failed(.offline) }
  #expect(await !desk.carryOut(try #require(desk.confirmation?.id)))
  #expect(await source.sent.isEmpty)
}

/// Why: a command that never left has no note, so only the desk knows of it.
@MainActor @Test func whatIsSentOutlivesItsPage() async throws {
  let source = Held()
  let desk = try await desk(source, item)
  await source.hold(.send)
  await source.failSend(.offline)
  desk.confirm(.command(.cancel), about: item)
  let id = try #require(desk.confirmation?.id)
  let sending = Task { await desk.carryOut(id) }
  try await until { await source.isWaiting(.send) }
  desk.close(item)
  #expect(desk.outstanding == [item])
  await source.letOne(.send)
  _ = await sending.value
  await desk.follow()
  guard case .refused(_, .notSent(.offline)) = desk.command(item)?.state else {
    Issue.record("\(String(describing: desk.command(item)?.state))")
    return
  }
  // Why: a note that stays brings the message back at the next start, so OK can't have put it away.
  await source.set { $0.keepsNotes = true }
  #expect(await desk.command(item)?.dismiss() == false)
  #expect(desk.outstanding == [item] && desk.command(item)?.isStuck == true)
  await source.set { $0.keepsNotes = false }
  await desk.command(item)?.dismiss()
  await desk.follow()
  #expect(desk.outstanding.isEmpty && desk.command(item) == nil)
}

/// Why: how the first one ended would else stand under a request that asks for something else.
@MainActor @Test func aResultThatWasNotReadIsNotReplaced() async throws {
  let source = Held()
  let desk = try await desk(source)
  let old = try #require(desk.approval(Fixtures.critical)?.listed)
  try await yes(desk, .reject)
  await source.list(
    ApprovalSummary(
      id: old.id, item: nil, title: old.title, askedAt: old.askedAt, critical: old.critical, digest: "changed",
      isDecidable: true))
  await desk.board.refresh()
  desk.close(subject)
  #expect(desk.open(subject))
  #expect(desk.approval(old.id)?.digest == old.digest && desk.approval(old.id)?.standing == .decided)
  await desk.approval(old.id)?.command.dismiss()
  #expect(desk.open(subject) && desk.approval(old.id)?.digest == "changed")
}

/// Why: the factory no longer lists what is approved, and an older card must not hide what was done since.
@MainActor @Test func anApprovalStaysInReachUntilACardSaysOtherwise() async throws {
  let source = Held()
  let desk = try await desk(source)
  let approval = try #require(desk.approval(Fixtures.critical))
  await source.failCard(.offline)
  try await yes(desk, .approve)
  #expect(approval.end == .approved && approval.card.state.value?.end == nil)
  // Why: taking it back must not wipe away how the approval ended before the owner has seen it.
  #expect(approval.standing == .decided && desk.offers(subject).isEmpty)
  await approval.command.dismiss()
  desk.close(subject)
  await desk.follow()
  #expect(desk.outstanding == [subject] && desk.board.state.value?.approvals.contains { $0.id == Fixtures.critical } == false)
  #expect(approval.standing == .closedElsewhere(.approved))

  await source.failCard(nil)
  await desk.follow()
  #expect(desk.open(subject) && desk.offers(subject) == [.withdraw])
  await source.failCard(.offline)
  try await yes(desk, .withdraw)
  // The card that is shown is from before, and says that it is approved.
  #expect(approval.card.state.value?.end == .approved && approval.end == .withdrawn)
  await approval.command.dismiss()
  #expect(approval.standing == .closedElsewhere(.withdrawn) && desk.offers(subject).isEmpty)
  desk.close(subject)
  #expect(desk.outstanding.isEmpty && desk.approval(Fixtures.critical) == nil)
}

@MainActor @Test func aUsedApprovalIsNoLongerKept() async throws {
  let source = Held()
  let desk = try await desk(source)
  try await yes(desk, .approve)
  await desk.approval(Fixtures.critical)?.command.dismiss()
  desk.close(subject)
  #expect(desk.outstanding == [subject])
  await source.use()
  await desk.follow()
  #expect(desk.outstanding.isEmpty && desk.approval(Fixtures.critical) == nil)
}

/// Why: after a new start the note of the approval is all that leads to it.
@MainActor @Test func anApprovalFromBeforeIsKept() async throws {
  let source = Held()
  let before = try await desk(source)
  try await yes(before, .approve)
  let command = try #require(before.command(subject)?.state.command)
  let desk = FactoryDesk(source)
  await desk.board.refresh()
  #expect(!desk.open(subject))
  desk.seen(command, .done)
  try await until { desk.approval(Fixtures.critical)?.canWithdraw == true }
  #expect(desk.outstanding == [subject] && desk.name(of: subject).contains("second factor"))
  #expect(desk.open(subject))
  try await yes(desk, .withdraw)
  #expect(desk.approval(Fixtures.critical)?.end == .withdrawn)
}

/// Why: a yes to a part of a change is no yes to the rest.
@MainActor @Test func anIncompletePatchCannotBeConfirmed() async throws {
  let source = Held()
  await source.set { $0.incomplete = true }
  let desk = try await desk(source)
  #expect(desk.offers(subject) == [.reject])
  desk.confirm(.command(.approve), about: subject)
  #expect(desk.confirmation == nil)

  let approval = try #require(desk.approval(Fixtures.critical))
  let project = try #require(desk.board.state.value?.project)
  let command = "node apps/cli/src/main.ts --project \(project) approve \(approval.id) --full --digest \(approval.digest)"
  #expect(approval.incompleteChange?.hasSuffix(command) == true)
  // Why: the owner copies the line into a shell.
  for (id, digest) in [("a$(x)", approval.digest), (approval.id, "sha256:$(x)")] as [(ApprovalID, Digest)] {
    let odd = ApprovalController(id, digest: digest, board: desk.board, source)
    await odd.card.refresh()
    #expect(odd.incompleteChange?.contains("main.ts") == false)
  }
}

/// Why: a page that is open while the login loses the project and gets it back said "approved" again after the factory
/// had said something newer.
@MainActor @Test func aLossOfAccessBringsNoOlderEndBack() async throws {
  let source = Held()
  let desk = try await desk(source)
  let approval = try #require(desk.approval(Fixtures.critical))
  func lose() async {
    await source.set { $0.denied = true }
    await desk.refresh()
    #expect(approval.end == nil && approval.standing == .failed(.gone))
    await source.set { $0.denied = false }
    await desk.refresh()
  }
  await source.failCard(.offline)
  try await yes(desk, .approve)
  await approval.command.dismiss()
  await lose()
  // No card has said anything else since.
  #expect(approval.end == .approved)
  await source.failCard(nil)
  await approval.card.refresh()
  #expect(approval.canWithdraw)
  await lose()
  #expect(approval.end == nil && approval.standing == .loading)
}

/// Why: whoever may no longer read a project still saw what was open of it.
@MainActor @Test func aRefusalClearsOpenPagesAndTheirHeadings() async throws {
  let source = Held()
  let desk = try await desk(source)
  let approval = try #require(desk.approval(Fixtures.critical))
  let detail = ScreenController.detail(of: "item-35", source)
  await detail.refresh()
  try #require(detail.state.value != nil && approval.outsideTitle != nil)
  await source.failCard(.gone)
  await approval.card.refresh()
  #expect(approval.outsideTitle == nil && approval.listed == nil)
  await source.failCard(nil)
  await approval.card.refresh()
  try #require(approval.card.state.value != nil)
  desk.confirm(.command(.approve), about: subject)
  await source.set { $0.denied = true }
  await desk.board.refresh()
  #expect(approval.card.state.value == nil && detail.state.value == nil)
  #expect(approval.outsideTitle == nil && desk.confirmation == nil)
  #expect(desk.note?.contains("Nothing was sent") == true)
  await source.set { $0.denied = false }
  await desk.board.refresh()
  #expect(approval.card.state.value == nil && detail.state.value == nil && desk.confirmation == nil)
  await approval.card.refresh()
  #expect(approval.card.state.value != nil && approval.outsideTitle != nil && desk.offers(subject) == [.approve, .reject])
}
#endif
