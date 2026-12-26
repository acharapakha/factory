import FactoryBoard
import FactoryModel
import Foundation
import Testing

private struct SharedCasesFile: Decodable { let cases: [SharedCase] }
private struct SharedFailure: Decodable { let at, reason: String }
private struct SharedBoardItem: Decodable { let key, status: String }
private struct SharedDep: Decodable { let key, state: String }
private struct ExpectedBlocker: Decodable { let key: String; let shown: Bool; let state: BoardBlockerState; let says: String }
private struct ExpectedReady: Decodable { let key: String; let state: BoardQueueState; let url: String?; let done: Int; let holdsUp: [String] }
private struct ExpectedWaiting: Decodable {
  let key: String; let state: BoardQueueState; let url: String?; let done: Int
  let circle, holdsUp: [String]; let blockers: [ExpectedBlocker]
}
private struct ExpectedQueue: Decodable {
  let current, complete: Bool; let inProgress: Int
  let ready: [ExpectedReady]; let waiting: [ExpectedWaiting]
}
private struct SharedTicket: Decodable {
  let key, title, url, state, priority, createdAt: String
  let ready: Bool; let dependsOn: [SharedDep]
}
private struct SharedCase: Decodable {
  let name, source, now, answerAt: String; let boardFresh, complete: Bool
  let queueFailure: SharedFailure?; let boardItems: [SharedBoardItem]
  let tickets: [SharedTicket]; let expected: ExpectedQueue
}

/// Why: the production Swift projection and the web board must run on identical wire-shaped inputs
/// and agree on readiness, active work, blockers, circles, stale answers, incomplete lists, and links.
@Suite("Shared Board Agreement")
struct BoardAgreementTests {
  @Test func productionProjectionAgreesWithSharedCases() throws {
    let url = try #require(
      Bundle.module.url(forResource: "board-cases", withExtension: "json", subdirectory: "Fixtures")
    )
    let file = try JSONDecoder().decode(SharedCasesFile.self, from: Data(contentsOf: url))
    #expect(file.cases.count >= 8)
    let iso = ISO8601DateFormatter()

    for shared in file.cases {
      let now = try #require(iso.date(from: shared.now))
      let answerAt = try #require(iso.date(from: shared.answerAt))
      let records = shared.boardItems.enumerated().map { idx, item in
        ItemRecord(
          id: ItemID("item-\(idx)"), ticket: TicketKey(item.key), title: nil, startedAt: answerAt,
          facts: ItemFacts(state: Open(item.status), lastChange: answerAt)
        )
      }
      let board = Board(project: "shared", asOf: now, records: records, hasOlder: false, approvals: [], knowsAllApprovals: true)
      let boardState: ScreenState<Board> =
        shared.boardFresh ? .fresh(board, readAt: now) : .stale(board, readAt: answerAt, problem: nil)
      let tickets: [TicketQueue.Ticket] = try shared.tickets.map { raw in
        TicketQueue.Ticket(
          key: TicketKey(raw.key), title: raw.title, url: URL(string: raw.url),
          isStarted: raw.state == "started", priority: Open(raw.priority),
          createdAt: try #require(iso.date(from: raw.createdAt)), isReady: raw.ready,
          dependsOn: raw.dependsOn.map { .init(key: TicketKey($0.key), state: Open($0.state)) }
        )
      }
      let failure = try shared.queueFailure.map { TicketQueue.Failure(at: try #require(iso.date(from: $0.at)), reason: $0.reason) }
      let queue = TicketQueue(
        answer: .init(at: answerAt, tickets: tickets, isComplete: shared.complete),
        failure: failure, isAsking: false, canRefreshFrom: nil
      )
      let projection = BoardProjection.make(
        board: boardState, queue: .fresh(queue, readAt: now), source: shared.source, now: now
      )

      #expect(projection.isCurrent == shared.expected.current, "\(shared.name): current")
      #expect(projection.isComplete == shared.expected.complete, "\(shared.name): complete")
      #expect(projection.inProgressCount == shared.expected.inProgress, "\(shared.name): inProgress")
      #expect(projection.isCurrent ? projection.wasReadyCount == 0 : projection.readyCount == 0)

      #expect(projection.queueReady.count == shared.expected.ready.count, "\(shared.name): ready count")
      for (actual, exp) in zip(projection.queueReady, shared.expected.ready) {
        #expect(actual.id.rawValue == exp.key)
        #expect(actual.kind == .queue(exp.state))
        #expect(actual.url?.absoluteString == exp.url)
        #expect(actual.doneDependencies == exp.done)
        #expect(actual.holdsUp.map(\.rawValue) == exp.holdsUp)
      }

      #expect(projection.queueWaiting.count == shared.expected.waiting.count, "\(shared.name): waiting count")
      for (actual, exp) in zip(projection.queueWaiting, shared.expected.waiting) {
        #expect(actual.id.rawValue == exp.key)
        #expect(actual.kind == .queue(exp.state))
        #expect(actual.url?.absoluteString == exp.url)
        #expect(actual.doneDependencies == exp.done)
        #expect(actual.circle.map(\.rawValue) == exp.circle)
        #expect(actual.holdsUp.map(\.rawValue) == exp.holdsUp)
        #expect(actual.blockers.count == exp.blockers.count)
        for (bActual, bExp) in zip(actual.blockers, exp.blockers) {
          #expect(bActual.key.rawValue == bExp.key && bActual.shown == bExp.shown && bActual.state == bExp.state && bActual.says == bExp.says)
        }
        #expect(projection.cardsByID[actual.id]?.column != .ready)
      }
    }
  }

  /// Why: loading, failed, stale, and incomplete states must never masquerade as "all done".
  @Test func loadingFailedStaleAndIncompletePrecedence() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let emptyBoard = Board(project: "demo", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let completeEmptyQueue = TicketQueue(answer: .init(at: now, tickets: [], isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)

    #expect(BoardProjection.make(board: .loading, queue: .loading, source: "linear", now: now).phase == .loading)
    if case .failed = BoardProjection.make(board: .failed(.offline), queue: .failed(.offline), source: "linear", now: now).phase {
    } else { Issue.record("Expected failed phase") }

    let incompleteQueue = TicketQueue(answer: .init(at: now, tickets: [], isComplete: false), failure: nil, isAsking: false, canRefreshFrom: nil)
    let incomplete = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(incompleteQueue, readAt: now), source: "linear", now: now)
    #expect(incomplete.phase == .content && incomplete.notices.contains { $0.id == "answer-incomplete" })

    let partialApprovalsBoard = Board(project: "demo", asOf: now, records: [], hasOlder: false, approvals: nil, knowsAllApprovals: false)
    let partialApprovals = BoardProjection.make(board: .fresh(partialApprovalsBoard, readAt: now), queue: .fresh(completeEmptyQueue, readAt: now), source: "linear", now: now)
    #expect(partialApprovals.phase == .content && partialApprovals.notices.contains { $0.id == "approvals-incomplete" })

    let allDone = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(completeEmptyQueue, readAt: now), source: "linear", now: now)
    #expect(allDone.phase == .allDone)
  }

  /// Why: ticket links must match the tracker's origin, normalizing the default HTTPS port 443.
  @Test func trackerLinkValidationNormalizesDefaultPort() {
    let normal = URL(string: "https://linear.app/team/issue/TK-1")
    let defaultPort = URL(string: "https://LINEAR.APP:443/team/issue/TK-1")
    #expect(BoardProjection.validatedURL(normal, source: "linear") == normal)
    #expect(BoardProjection.validatedURL(defaultPort, source: "linear") == defaultPort)
    #expect(BoardProjection.validatedURL(URL(string: "https://linear.app:8443/team/issue/TK-1"), source: "linear") == nil)
    #expect(BoardProjection.validatedURL(URL(string: "http://linear.app/team/issue/TK-1"), source: "linear") == nil)
    #expect(BoardProjection.validatedURL(URL(string: "https://linear.app.evil.example/team/issue/TK-1"), source: "linear") == nil)
    #expect(BoardProjection.validatedURL(URL(string: "https://user@linear.app/team/issue/TK-1"), source: "linear") == nil)
    #expect(BoardProjection.validatedURL(normal, source: nil) == nil)
    #expect(BoardProjection.validatedURL(normal, source: "other") == nil)
  }
}
