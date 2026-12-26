import FactoryModel
import Foundation

import struct CryptoKit.SHA256

/// The real factory. It reads what the board in the browser reads, by the same rules, and sends no command yet.
public actor HTTPSource: FactorySource {
  private let transport: Transport
  private let project: String
  private let every: Duration
  /// The mark of a request belongs to its exact content, so an answer stays true.
  private var marks: [Digest: Critical] = [:]

  /// Nil for an address to which a login may not be sent: it has to be HTTPS or this device itself.
  public init?(address: URL, project: String, logins: any LoginStore, askEvery every: Duration = .seconds(5)) {
    guard let transport = Transport(address: address, logins: logins) else { return nil }
    self.transport = transport
    self.project = project
    self.every = every
  }

  // MARK: Reads

  public func board() async throws(SourceProblem) -> Board {
    let asOf = Date()
    // The items come first: a request that is made in between then shows up, and none is hidden.
    let work = try await transport.ask(Wire.listWork(projectId: project))
    try same(work.projectId)
    let inbox = await openApprovals()
    return Board(
      project: project, asOf: asOf, records: work.items.map(ItemRecord.init), hasOlder: work.next != nil,
      approvals: inbox?.approvals, knowsAllApprovals: inbox?.isWhole ?? false)
  }

  /// The items are worth showing without the inbox, so whatever goes wrong here only leaves the requests unknown.
  private func openApprovals() async -> (approvals: [ApprovalSummary], isWhole: Bool)? {
    guard let page = try? await transport.ask(Wire.getInbox(projectId: project, state: "open", limit: "100")) else {
      return nil
    }
    var approvals: [ApprovalSummary] = []
    for entry in page.entries {
      guard case .inline(let body) = entry.body.value, case .approval(let approval) = body.data else { continue }
      let view = approval.view
      guard view.state == .known(.pending), view.projectId == project else { continue }
      approvals.append(
        ApprovalSummary(
          id: ApprovalID(view.scope.approvalId), item: entry.thread.map { ItemID($0.itemId) },
          title: written(view.title), askedAt: entry.createdAt, critical: await critical(view),
          digest: Digest(view.scope.scopeDigest), isDecidable: view.isDecidable))
    }
    let open = Set(approvals.map(\.digest))
    marks = marks.filter { open.contains($0.key) }
    return (approvals, page.next == nil)
  }

  /// Not critical is only what the evidence of the request says, too. Any answer that doesn't fit is `unknown`.
  private func critical(_ view: Wire.ApprovalView) async -> Critical {
    let digest = Digest(view.scope.scopeDigest)
    if let known = marks[digest] { return known }
    let id = view.scope.approvalId
    let read = try? await transport.ask(Wire.getApprovalMark(projectId: project, id: id))
    guard let read, read.scopeDigest == digest.rawValue, read.approvalId == id, let hits = read.mark?.hits else {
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
    if critical != .unknown { marks[digest] = critical }
    return critical
  }

  public func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
    let view = try await transport.ask(Wire.getApproval(projectId: project, id: id.rawValue))
    try same(view.projectId)
    guard view.scope.approvalId == id.rawValue else { throw .noAnswer }
    async let critical = critical(view)
    async let change = change(of: view)
    return await ApprovalCard(
      id: id, digest: Digest(view.scope.scopeDigest), title: written(view.title), isPending: view.state == .known(.pending),
      isDecidable: view.isDecidable, critical: critical, would: view.consequences.approve,
      isUntrusted: view.labels.untrusted || view.bundle.labels.untrusted,
      steps: view.scope.steps.map { step in
        .init(
          id: step.stepId, action: step.action, target: written("\(step.targetRef.system) \(step.targetRef.object)"),
          revision: step.targetRef.revision.map(written), commit: step.artifactRevision.map(written),
          conditions: step.conditions.map { condition in
            let parameters = (condition.parameters ?? [:]).sorted { $0.key < $1.key }
            return written(([condition.variant] + parameters.map { "\($0.key): \($0.value)" }).joined(separator: ", "))
          })
      },
      evidence: view.bundle.items.map { .init(name: "\($0.variant.word): \($0.ref.id)", digest: Digest($0.digest)) },
      change: change)
  }

  /// The change is shown only when its bytes are the ones that the evidence of the request names.
  private func change(of view: Wire.ApprovalView) async -> ChangeAnswer {
    let diffs = view.bundle.items.filter { $0.variant == .known(.diff) }
    let commits = Set(view.scope.steps.map(\.artifactRevision))
    guard diffs.count == 1, commits.count == 1, case .some(.some(let commit)) = commits.first else { return .none }
    let read = Wire.getEntryEvidence(projectId: project, entryId: view.scope.approvalId, id: diffs[0].ref.id)
    guard let sent = try? await transport.ask(read), let bytes = Data(base64Encoded: sent.bytes) else {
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
    async let review = part(Wire.getWorkReview(projectId: project, id: item.rawValue))
    async let usage = part(Wire.getSpend(projectId: project, id: item.rawValue, scope: "own"))
    let (reviewed, used) = await (review, usage)
    // One of them is worth showing alone. Without both there is nothing to show.
    if case .failure(let problem) = reviewed, case .failure = used { throw problem }
    let ownReview = (try? reviewed.get()).flatMap { $0.itemId == item.rawValue ? Review($0.review) : nil }
    let ownUsage = (try? used.get()).flatMap { $0.rootItemId == item.rawValue ? Usage($0.quantitiesByUnit) : nil }
    return ItemDetail(review: ownReview, usage: ownUsage)
  }
  private func part<Answer>(_ read: Read<Answer>) async -> Result<Answer, SourceProblem> {
    do throws(SourceProblem) { return .success(try await transport.ask(read)) } catch { return .failure(error) }
  }

  public func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
    let read = Wire.getTicketQueue(projectId: project, refresh: refresh == .now ? "now" : "when_old")
    // The factory answers after 20 seconds, even while the tracker still thinks.
    let queue = try await transport.ask(read, within: 25)
    try same(queue.projectId)
    return TicketQueue(queue)
  }

  public nonisolated func changes() -> AsyncStream<Void> {
    let (stream, continuation) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
    let ticking = Task { [every] in
      while (try? await Task.sleep(for: every)) != nil { continuation.yield() }
    }
    continuation.onTermination = { _ in ticking.cancel() }
    return stream
  }

  // MARK: Commands

  public nonisolated var takesCommands: Bool { false }
  public func question(for _: ApprovalID, digest _: Digest) async throws(SourceProblem) -> ApprovalQuestion {
    throw .noAnswer
  }
  public func send(_: FactoryCommand) async throws(AnswerLost) -> CommandAnswer { .refused(.notOffered) }
  public func outcome(of _: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? { nil }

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
