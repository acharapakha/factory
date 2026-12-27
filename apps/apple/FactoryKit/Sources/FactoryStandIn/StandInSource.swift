// No release has a made-up factory in it.
#if DEBUG
import FactoryModel
import Foundation

/// A factory that exists only in this process, for building and testing screens. It keeps what is decided, so a screen
/// can be walked from its start to its end.
public actor StandInSource: FactorySource {
  public nonisolated let boardReads = BoardReads()
  private let scenario: Scenario
  private let now: @Sendable () -> Date
  /// How many seconds a second of a scenario takes. Tests make it short.
  private let pace: Double
  private let fixtures: Fixtures

  private var records: [ItemRecord] = []
  private var cards: [ApprovalID: ApprovalCard] = [:]
  private var tickets = TicketQueue(answer: nil, failure: nil, isAsking: false, canRefreshFrom: nil)
  private var isFilled = false
  /// When each request that followed a withdrawal was asked.
  private var askedAnew: [ApprovalID: Date] = [:]
  /// Requests with a decision that is accepted and not done yet. Another one comes too late.
  private var taken: Set<ApprovalID> = []
  private var receipts: [UUID: CommandAnswer] = [:]
  /// Commands whose answer was lost and that nobody can be told about yet.
  private var hidden: Set<UUID> = []
  private var isReachable: Bool
  private var opened: Set<ApprovalID> = []
  private var hasStarted = false
  /// Somebody has written something else in the tickets.
  private var hasNewTexts = false
  private var readers: [UUID: AsyncStream<Void>.Continuation] = [:]

  public init(_ scenario: Scenario = .everyday, pace: Double = 1, now: @escaping @Sendable () -> Date = { Date() }) {
    self.scenario = scenario
    self.now = now
    self.pace = pace
    let fixtures = Fixtures(start: now())
    self.fixtures = fixtures
    isReachable = scenario != .offline
  }

  /// Makes the world at the first question, off the main actor. A long change takes a while.
  private func fill() {
    isFilled = true
    records = fixtures.open + fixtures.ended
    tickets = fixtures.queue
    var critical: ChangeAnswer?
    var harmless: ChangeAnswer?
    switch scenario {
    case .empty:
      records = []
      tickets = TicketQueue(
        answer: .init(at: now(), tickets: [], isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)
    case .nobodyNeeded: records = records.filter { ["item-40", "item-39", "item-37", "item-31"].contains($0.id) }
    case .nothingOpen, .ticketChanges: records = fixtures.ended.filter { $0.facts.state != .known(.delivered) }
    case .many:
      records = fixtures.open.prefix(2) + fixtures.many
      tickets = fixtures.manyTickets
    case .hugeChange: critical = .shown(Diffs.change(Diffs.huge, commit: Fixtures.criticalCommit))
    case .changeUnreadable: (critical, harmless) = (.unreadable, .differs)
    default: break
    }
    let ids = Set(records.map(\.id))
    cards = [fixtures.card(Fixtures.critical, change: critical), fixtures.card(Fixtures.harmless, change: harmless)]
      .filter { ids.contains(fixtures.summary($0).item ?? "") }.reduce(into: [:]) { $0[$1.id] = $1 }
  }

  // MARK: Reads

  public func board() async throws(SourceProblem) -> Board {
    try await answer()
    if scenario == .goesOffline, !hasStarted { later(10) { $0.isReachable = false } }
    hasStarted = true
    let open = cards.values.filter(\.isPending).map { fixtures.summary($0, askedAt: askedAnew[$0.id]) }
    let isKnown = scenario != .inboxUnknown
    return Board(
      project: "library-map", asOf: now(), records: records, hasOlder: scenario == .many,
      approvals: isKnown ? open : nil, knowsAllApprovals: isKnown)
  }

  public func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
    try await answer()
    guard let card = cards[id] else { throw .gone }
    if opened.insert(id).inserted, id == Fixtures.critical {
      switch scenario {
      case .decidedElsewhere: later(8) { $0.close(id, approved: true) }
      case .changedWhileOpen: later(8) { $0.cards[id] = $0.fixtures.card(id, revision: 2) }
      default: break
      }
    }
    return card
  }

  public func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
    try await answer()
    guard records.contains(where: { $0.id == item }) else { throw .gone }
    return fixtures.detail(of: item)
  }

  public func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
    try await answer()
    // Like the real one it asks the tracker anew when its answer is ten minutes old.
    if let answer = tickets.answer, refresh == .now || now().timeIntervalSince(answer.at) > 10 * 60 {
      tickets = TicketQueue(
        answer: .init(at: now(), tickets: answer.tickets, isComplete: answer.isComplete), failure: nil,
        isAsking: false, canRefreshFrom: now().addingTimeInterval(60))
    }
    return tickets
  }

  public func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer {
    try await answer()
    guard let listed = tickets.answer?.tickets.first(where: { $0.key == ticket }) else { return .refused(reason: "not_found") }
    return .text(fixtures.text(of: listed, isNew: hasNewTexts))
  }

  public nonisolated func changes() -> AsyncStream<Void> {
    let (stream, continuation) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
    let id = UUID()
    // As from a real factory. Without it every page turns old after a minute, though the factory is there.
    let ticking = Task { while (try? await Task.sleep(for: .seconds(5))) != nil { continuation.yield() } }
    continuation.onTermination = { _ in ticking.cancel(); Task { await self.forget(id) } }
    Task { await self.add(id, continuation) }
    return stream
  }

  // MARK: Commands

  public nonisolated func takes(_: FactoryCommand.Kind) -> Bool { true }

  public func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
    try await answer()
    guard cards[approval]?.digest == digest else { throw .gone }
    return scenario == .code ? .code : .yes
  }

  public func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
    if let known = receipts[command.id], !hidden.contains(command.id) { return known }
    do { try await answer() } catch { return .refused(.notSent(error)) }
    if scenario == .commandNotSent { return .refused(.notSent(.offline)) }
    let isNew = receipts[command.id] == nil
    if isNew { receipts[command.id] = take(command) }
    if scenario == .answerLost, isNew {
      hidden.insert(command.id)
      later(10) { $0.hidden.remove(command.id) }
      throw AnswerLost()
    }
    hidden.remove(command.id)
    return receipts[command.id] ?? .accepted
  }

  public func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
    try await answer()
    return hidden.contains(command.id) ? nil : receipts[command.id]
  }
  // This factory ends with the app, so nothing of it is left at the next start.
  public func unsettled() -> [FactoryCommand] { [] }
  public func forget(_: FactoryCommand) -> Bool { true }

  // MARK: What happens inside

  /// The time a real answer takes, and the ways in which there is none.
  private func answer() async throws(SourceProblem) {
    if !isFilled { fill() }
    try? await Task.sleep(for: .seconds((scenario == .slow ? 4 : 0.15) * pace))
    if !isReachable { throw .offline }
    if scenario == .signedOut { throw .signedOut }
  }

  private func later(_ seconds: Double, _ change: @escaping @Sendable (isolated StandInSource) -> Void) {
    Task {
      try? await Task.sleep(for: .seconds(seconds * pace))
      change(self)
      tell()
    }
  }
  private func tell() { for reader in readers.values { reader.yield() } }
  private func forget(_ id: UUID) { readers[id] = nil }
  private func add(_ id: UUID, _ reader: AsyncStream<Void>.Continuation) {
    readers[id] = reader
    // What happened between the first question and now is not missed.
    reader.yield()
  }

  private func take(_ command: FactoryCommand) -> CommandAnswer {
    if scenario == .refused { return .refused(.notAllowed) }
    if let refusal = refusal(command.action) { return .refused(refusal) }
    if scenario == .otherDeviceWins, let id = Self.decided(command.action) {
      taken.insert(id)
      later(5) {
        $0.close(id, approved: true)
        $0.receipts[command.id] = .refused(.decidedElsewhere)
      }
      return .accepted
    }
    if scenario == .accepted {
      if let id = Self.decided(command.action) { taken.insert(id) }
      later(5) {
        $0.apply(command.action)
        $0.receipts[command.id] = .done
      }
      return .accepted
    }
    apply(command.action)
    tell()
    return .done
  }

  private func refusal(_ action: FactoryCommand.Action) -> Refusal? {
    switch action {
    case .approve(let id, let digest, let code):
      if let refusal = refusal(id, digest) { return refusal }
      return scenario == .code && code != "123456" ? .wrongCode : nil
    case .reject(let id, let digest, _): return refusal(id, digest)
    case .withdraw(let id, let digest):
      return cards[id].map { $0.isWithdrawable && $0.digest == digest } == true ? nil : .notAllowed
    case .start(let key, let seen, let revision):
      if scenario == .ticketChanges { hasNewTexts = true }
      let ticket = tickets.answer?.tickets.first { $0.key == key }
      guard let ticket, ticket == seen, fixtures.text(of: ticket, isNew: hasNewTexts).revision == revision else {
        return .notAsShown
      }
      let board = Board(
        project: "library-map", asOf: now(), records: records, hasOlder: false, approvals: nil, knowsAllApprovals: false)
      switch board.hold(on: ticket) {
      case nil: return nil
      case .openWork: return .other(code: "open_item")
      default: return .notAllowed
      }
    case .resume(let id, let seen), .cancel(let id, let seen, _):
      let item = records.first { $0.id == id }
      if seen == nil || item?.version != seen { return .notAsShown }
      return item == nil || item?.facts.endReason != nil ? .other(code: "no_change") : nil
    }
  }
  private static func decided(_ action: FactoryCommand.Action) -> ApprovalID? {
    switch action {
    case .approve(let id, _, _), .reject(let id, _, _): id
    case .withdraw, .start, .resume, .cancel: nil
    }
  }
  private func refusal(_ id: ApprovalID, _ digest: Digest) -> Refusal? {
    guard let card = cards[id], card.isPending, !taken.contains(id) else { return .decidedElsewhere }
    return card.digest == digest ? nil : .changed
  }

  private func apply(_ action: FactoryCommand.Action) {
    switch action {
    case .approve(let id, _, _): close(id, approved: true)
    case .reject(let id, _, _): close(id, approved: false)
    case .withdraw(let id, _): withdraw(id)
    case .start(let key, _, _): start(key)
    case .resume(let id, _):
      change(id) {
        $0.waitsFor = nil
        $0.tasks = [.init(state: "running", phase: .known(.inTurn))]
      }
    case .cancel(let id, _, _):
      change(id) { $0.state = .known(.stopping) }
      later(6) {
        $0.change(id) {
          $0.state = .known(.cancelled)
          $0.endReason = "owner_cancelled"
        }
      }
    }
  }

  private func close(_ id: ApprovalID, approved: Bool) {
    guard let card = cards[id], let item = fixtures.summary(card).item else { return }
    guard approved else {
      cards[id] = nil
      return change(item) {
        $0.state = .known(.cancelled)
        $0.endReason = "rejected"
      }
    }
    // An approval can be taken back for as long as nothing was pushed. Only after that something is done under it.
    cards[id] = card.approved()
    change(item) { $0.waitsFor = nil }
    later(60) {
      guard $0.cards[id]?.isWithdrawable == true else { return }
      $0.cards[id] = nil
      let end = $0.now().addingTimeInterval(2 * 3_600)
      $0.change(item) {
        $0.waitsFor = .init(.known(.checks))
        $0.waitUntil = end
        $0.pullRequest = .known(
          repository: "example/library-map", number: 121, url: URL(string: "https://example.com/library-map/pull/121"),
          mergedAs: nil)
      }
    }
  }

  /// The factory asks again after that, and only the owner can answer. Nothing of the approval is left.
  private func withdraw(_ id: ApprovalID) {
    guard let card = cards.removeValue(forKey: id), let item = fixtures.summary(card).item else { return }
    // The same change in a new request, for which no earlier yes counts.
    let round = askedAnew.count + 3
    let next = ApprovalID("\(Fixtures.isCritical(id) ? Fixtures.critical : Fixtures.harmless)-\(round)")
    askedAnew[next] = now()
    cards[next] = fixtures.card(next, revision: round, change: card.change)
    change(item) { $0.waitsFor = nil }
  }
  private func start(_ key: TicketKey) {
    guard let answer = tickets.answer, let ticket = answer.tickets.first(where: { $0.key == key }) else { return }
    let number = key.rawValue.split(separator: "-").last.map(String.init) ?? key.rawValue
    records.insert(
      ItemRecord(
        id: ItemID("item-\(number)"), ticket: key, title: ticket.title, startedAt: now(),
        facts: ItemFacts(state: .known(.ready), lastChange: now()), version: .init(revision: "1", stoppedRuns: [])), at: 0)
    let rest = answer.tickets.filter { $0.key != key }
    tickets = TicketQueue(
      answer: .init(at: answer.at, tickets: rest, isComplete: answer.isComplete), failure: tickets.failure,
      isAsking: false, canRefreshFrom: tickets.canRefreshFrom)
  }

  private func change(_ id: ItemID, _ edit: (inout ItemFacts) -> Void) {
    guard let index = records.firstIndex(where: { $0.id == id }) else { return }
    edit(&records[index].facts)
    records[index].facts.lastChange = now()
    let revision = records[index].version.flatMap { Int($0.revision) } ?? 0
    records[index].version = Fixtures.version(revision + 1, id, records[index].facts)
  }
}

extension ApprovalCard {
  fileprivate func approved() -> ApprovalCard {
    ApprovalCard(
      id: id, digest: digest, title: title, end: .approved, isDecidable: false, critical: critical,
      would: lines.map(\.text).joined(separator: "\n"), isUntrusted: isUntrusted, steps: steps, evidence: evidence,
      change: change, isWithdrawable: true)
  }
}
#endif
