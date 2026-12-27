import FactoryModel
import Foundation

import struct CryptoKit.SHA256

/// The real factory. It reads what the board in the browser reads, by the same rules. The commands are in
/// `HTTPCommands.swift`.
public actor HTTPSource: FactorySource {
  public nonisolated let boardReads = BoardReads()
  let transport: Transport
  nonisolated let project: String
  /// What the factory offers in this project.
  nonisolated let operations: Set<String>
  /// Nil for a source that only reads.
  nonisolated let saved: SavedCommands?
  let every: Duration
  private let within: Duration
  struct Confirmation {
    let digest: Digest
    let challenge: String
  }
  var confirmations: [ApprovalID: Confirmation] = [:]
  /// Commands that were sent and are not answered yet.
  var underWay: Set<FactoryCommand.ID> = []
  /// Told of a command that is refused because of a note that this login can't settle any more.
  let onStuck: @Sendable (FactoryCommand) -> Void
  /// Commands that have ended, until the owner has seen it.
  var ended: [FactoryCommand.ID: CommandAnswer] = [:]
  /// The questions about receipts that have no answer yet. One that is no longer here has nothing to tell any more.
  var lookups: [FactoryCommand.ID: (id: UUID, answer: Task<Result<CommandAnswer?, SourceProblem>, Never>)] = [:]
  /// When a receipt was last asked for, by a screen or by the session.
  var asked: [FactoryCommand.ID: ContinuousClock.Instant] = [:]
  /// The mark of a request belongs to its exact content, so an answer stays true. Two requests can have the same digest,
  /// for it doesn't hold their ID.
  private var marks: [Asked: Critical] = [:]
  private struct Asked: Hashable {
    let id: String
    let digest: String
    init(_ view: Wire.ApprovalView) { (id, digest) = (view.scope.approvalId, view.scope.scopeDigest) }
  }

  /// A source that only reads. Nil for an address to which a login may not be sent: it has to be HTTPS or this device
  /// itself.
  public init?(
    address: URL, project: String, logins: any LoginStore, askEvery every: Duration = .seconds(5),
    answersWithin within: Duration = .seconds(10)
  ) {
    guard let transport = Transport(address: address, logins: logins) else { return nil }
    self.init(transport, project: project, operations: [], saved: nil, askEvery: every, answersWithin: within)
  }
  /// `project` is what `discover` gave, so that only what the factory offers is ever sent. `login` is the one that
  /// `transport` sends.
  init(
    _ transport: Transport, _ project: FactoryProject, login: String, commandsIn folder: URL,
    askEvery every: Duration = .seconds(5), onStuck: @escaping @Sendable (FactoryCommand) -> Void = { _ in }
  ) {
    self.init(
      transport, project: project.id, operations: project.operations,
      saved: SavedCommands(in: folder, factory: transport.address, project: project.id, login: login), askEvery: every,
      onStuck: onStuck)
  }
  private init(
    _ transport: Transport, project: String, operations: Set<String>, saved: SavedCommands?,
    askEvery every: Duration = .seconds(5), answersWithin within: Duration = .seconds(10),
    onStuck: @escaping @Sendable (FactoryCommand) -> Void = { _ in }
  ) {
    self.onStuck = onStuck
    self.transport = transport
    self.project = project
    self.operations = operations
    self.saved = saved
    self.every = every
    self.within = within
  }

  // MARK: Reads

  public func board() async throws(SourceProblem) -> Board {
    let asOf = Date()
    // All its parts together get this long. A mark that is not read by then is unknown.
    let deadline = ContinuousClock.now + within
    // The items come first: a request that is made in between then shows up, and none is hidden.
    let work = try await transport.ask(Wire.listWork(projectId: project), by: deadline)
    try same(work.projectId)
    let inbox = try await openApprovals(by: deadline)
    return Board(
      project: project, asOf: asOf, records: work.items.map(ItemRecord.init), hasOlder: work.next != nil,
      approvals: inbox?.approvals, knowsAllApprovals: inbox?.isWhole ?? false)
  }

  /// The items are worth showing without the inbox, so what goes wrong here only leaves the requests unknown.
  private func openApprovals(
    by deadline: ContinuousClock.Instant
  ) async throws(SourceProblem) -> (approvals: [ApprovalSummary], isWhole: Bool)? {
    let read = Wire.getInbox(projectId: project, state: "open", limit: "100")
    guard let page = try await part(read, by: deadline) else { return nil }
    var approvals: [ApprovalSummary] = []
    var isWhole = page.next == nil
    var seen: Set<Asked> = []
    for entry in page.entries {
      // One that can't be understood may be a request, so it isn't passed over in silence.
      guard case .inline(let body) = entry.body.value, entry.projectId == project else {
        isWhole = false
        continue
      }
      if case .other = body.data { isWhole = false }
      guard case .approval(let approval) = body.data else { continue }
      let view = approval.view
      guard case .known(let state) = view.state, view.projectId == project else {
        isWhole = false
        continue
      }
      guard state == .pending else { continue }
      seen.insert(Asked(view))
      approvals.append(
        ApprovalSummary(
          id: ApprovalID(view.scope.approvalId), item: entry.thread.map { ItemID($0.itemId) },
          title: written(view.title), askedAt: entry.createdAt, critical: try await critical(view, by: deadline),
          digest: Digest(view.scope.scopeDigest), isDecidable: view.isDecidable))
    }
    marks = marks.filter { seen.contains($0.key) }
    return (approvals, isWhole)
  }

  /// Not critical is only what the evidence of the request says, too. Any answer that doesn't fit is `unknown`.
  private func critical(
    _ view: Wire.ApprovalView, by deadline: ContinuousClock.Instant
  ) async throws(SourceProblem) -> Critical {
    let asked = Asked(view)
    if let known = marks[asked] { return known }
    let read = try await part(Wire.getApprovalMark(projectId: project, id: asked.id), by: deadline)
    guard let read, read.scopeDigest == asked.digest, read.approvalId == asked.id, let hits = read.mark?.hits else {
      return .unknown
    }
    let named = view.bundle.items.filter { $0.ref.kind == "critical_mark" }
    let critical: Critical =
      switch read.state {
      case .known(.critical) where !hits.isEmpty:
        .critical(
          hits.map {
            .init(
              rule: written($0.rule), reason: written($0.reason), subjects: $0.subjects.map(written),
              subjectCount: $0.subjectCount)
          })
      case .known(.notCritical) where hits.isEmpty && named.count == 1 && named[0].digest == Self.emptyMark:
        .notCritical
      default: .unknown
      }
    if critical != .unknown { marks[asked] = critical }
    return critical
  }

  public func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
    let deadline = ContinuousClock.now + within
    let view = try await transport.ask(Wire.getApproval(projectId: project, id: id.rawValue), by: deadline)
    try same(view.projectId)
    guard view.scope.approvalId == id.rawValue else { throw .noAnswer }
    async let marked = result { () throws(SourceProblem) in try await self.critical(view, by: deadline) }
    async let read = result { () throws(SourceProblem) in try await self.change(of: view, by: deadline) }
    let (critical, change) = (try await marked.get(), try await read.get())
    return ApprovalCard(
      id: id, digest: Digest(view.scope.scopeDigest), title: written(view.title), end: view.end,
      isDecidable: view.isDecidable, critical: critical, would: view.consequences.approve,
      isUntrusted: view.labels.untrusted || view.bundle.labels.untrusted,
      steps: view.scope.steps.map { step in
        .init(
          id: step.stepId, action: ApprovalCard.Step.words(step.action), target: written("\(step.targetRef.system) \(step.targetRef.object)"),
          revision: step.targetRef.revision.map(written), commit: step.artifactRevision.map(written),
          conditions: step.conditions.map { condition in
            let parameters = (condition.parameters ?? [:]).sorted { $0.key < $1.key }
            return ([ApprovalCard.Step.words(condition.variant)] + parameters.map { written("\($0.key): \($0.value)") })
              .joined(separator: ", ")
          })
      },
      evidence: view.bundle.items.map { 
        .init(
          name: "\($0.ref.kind == "critical_mark" ? $0.ref.kind : $0.variant.word): \($0.ref.id)", digest: Digest($0.digest))
      },
      change: change, isWithdrawable: view.actions.contains { $0.operationId.word == "WithdrawApproval" })
  }

  /// The change is shown only when its bytes are the ones that the evidence of the request names.
  private func change(
    of view: Wire.ApprovalView, by deadline: ContinuousClock.Instant
  ) async throws(SourceProblem) -> ChangeAnswer {
    let diffs = view.bundle.items.filter { $0.variant == .known(.diff) }
    let commits = Set(view.scope.steps.map(\.artifactRevision))
    guard diffs.count == 1, commits.count == 1, case .some(.some(let commit)) = commits.first else { return .none }
    let read = Wire.getEntryEvidence(projectId: project, entryId: view.scope.approvalId, id: diffs[0].ref.id)
    guard let sent = try await part(read, by: deadline), let bytes = Data(base64Encoded: sent.bytes) else {
      return .unreadable
    }
    let digest = Self.digest(bytes)
    guard digest == diffs[0].digest, sent.byteCount == bytes.count, sent.projectId == project else { return .differs }
    return .shown(await Self.read(commit: written(commit), digest: digest, bytes: bytes))
  }
  /// Off this actor, so that a long change holds up no other question.
  @concurrent private static func read(commit: String, digest: String, bytes: Data) async -> Change {
    Change(commit: commit, digest: Digest(digest), bytes: bytes)
  }

  public func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
    let deadline = ContinuousClock.now + within
    let (reviewing, using) = (
      Wire.getWorkReview(projectId: project, id: item.rawValue),
      Wire.getSpend(projectId: project, id: item.rawValue, scope: "own")
    )
    async let reviewed = result { () throws(SourceProblem) in try await self.transport.ask(reviewing, by: deadline) }
    async let used = result { () throws(SourceProblem) in try await self.transport.ask(using, by: deadline) }
    let answers = await (review: reviewed, usage: used)
    if case .failure(.signedOut) = answers.review { throw .signedOut }
    if case .failure(.signedOut) = answers.usage { throw .signedOut }
    let review = (try? answers.review.get()).flatMap {
      $0.projectId == project && $0.itemId == item.rawValue ? Review($0.review) : nil
    }
    let usage = (try? answers.usage.get()).flatMap {
      $0.projectId == project && $0.rootItemId == item.rawValue ? Usage($0.quantitiesByUnit) : nil
    }
    // One of them is worth showing alone. Without both there is nothing to show.
    if review == nil, usage == nil {
      if case .failure(let problem) = answers.review { throw problem }
      throw .noAnswer
    }
    return ItemDetail(review: review, usage: usage)
  }

  /// A part that the rest is worth showing without: nil when it can't be read. Whoever is signed out sees nothing at all.
  private func part<Answer>(
    _ read: Read<Answer>, by deadline: ContinuousClock.Instant
  ) async throws(SourceProblem) -> Answer? {
    do throws(SourceProblem) {
      return try await transport.ask(read, by: deadline)
    } catch {
      if error == .signedOut || error == .gone { throw error }
      return nil
    }
  }
  func result<Answer: Sendable>(
    _ ask: () async throws(SourceProblem) -> Answer
  ) async -> Result<Answer, SourceProblem> {
    do throws(SourceProblem) { return .success(try await ask()) } catch { return .failure(error) }
  }

  public func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
    let read = Wire.getTicketQueue(projectId: project, refresh: refresh == .now ? "now" : "when_old")
    // The factory answers after 20 seconds, even while the tracker still thinks.
    let queue = try await transport.ask(read, by: .now + .seconds(25))
    try same(queue.projectId)
    return try TicketQueue(queue)
  }

  public func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer {
    let read = Wire.getTicket(projectId: project, id: ticket.rawValue)
    // The factory asks the tracker for it, as for the queue.
    let said = try await transport.ask(read, by: .now + .seconds(25))
    try same(said.projectId)
    guard said.key == ticket.rawValue else { throw .noAnswer }
    switch said.answer {
    case .ticket(let text): return .text(TicketText(text))
    case .refusal(let refusal): return .refused(reason: refusal.reason)
    case .other: throw .versionsDiffer
    }
  }

  public nonisolated func changes() -> AsyncStream<Void> {
    let (stream, continuation) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
    let ticking = Task { [every] in
      while (try? await Task.sleep(for: every)) != nil { continuation.yield() }
    }
    continuation.onTermination = { _ in ticking.cancel() }
    return stream
  }

  // MARK: Checks

  private func same(_ answered: String) throws(SourceProblem) {
    if answered != project { throw .noAnswer }
  }
  static func digest(_ bytes: Data) -> String {
    "sha256:" + SHA256.hash(data: bytes).map { String($0 >> 4, radix: 16) + String($0 & 15, radix: 16) }.joined()
  }
  /// What the evidence of a request names when no rule found anything.
  private static let emptyMark = digest(Data(#"{"hits":[]}"#.utf8))
}

extension Wire.ApprovalView {
  fileprivate var end: ApprovalEnd? {
    switch state {
    case .known(.pending): nil
    case .known(.approved): .approved
    case .known(.consumed): .used
    case .known(.denied): .denied
    case .known(.expired): .expired
    // Only taking an approval back gives this cause.
    case .known(.voided): voidCause == .known(.revoked) ? .withdrawn : .voided
    case .other: .unknown
    }
  }
}
