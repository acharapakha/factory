import FactoryBoard
import FactoryModel
import Foundation
import Testing

private struct SharedCasesFile: Decodable { let cases: [SharedCase] }
private struct SharedFailure: Decodable { let at, reason: String }
private struct SharedBacklog: Decodable { let count: Int; let complete: Bool }
private struct SharedBoardItem: Decodable { let key, status: String }
private struct SharedDep: Decodable { let key, state: String }
private struct ExpectedBlocker: Decodable { let key: String; let shown: Bool; let state: BoardBlockerState; let says: String }
private struct ExpectedReady: Decodable { let key: String; let state: BoardQueueState; let url: String?; let done: Int; let holdsUp: [String] }
private struct ExpectedWaiting: Decodable {
  let key: String; let state: BoardQueueState; let url: String?; let done: Int
  let circle, holdsUp: [String]; let blockers: [ExpectedBlocker]
}
private struct ExpectedQueue: Decodable {
  let current, complete: Bool; let backlogText: String?; let inProgress: Int
  let ready: [ExpectedReady]; let waiting: [ExpectedWaiting]
}
private struct SharedTicket: Decodable {
  let key, title, url, state, priority, createdAt: String
  let ready: Bool; let dependsOn: [SharedDep]
}
private struct SharedCase: Decodable {
  let name, source, now, answerAt: String; let boardFresh, complete: Bool
  let queueFailed: Bool?; let backlog: SharedBacklog?
  let queueFailure: SharedFailure?; let boardItems: [SharedBoardItem]
  let tickets: [SharedTicket]; let expected: ExpectedQueue
}

/// Why: the production Swift projection and the web board must run on identical wire-shaped inputs
/// and agree on displayed columns, counts, readiness, active work, blockers, circles, stale/failed states, and links.
@Suite("Shared Board Agreement")
struct BoardAgreementTests {
  @Test func productionProjectionAgreesWithSharedCases() throws {
    let url = try #require(
      Bundle.module.url(forResource: "board-cases", withExtension: "json", subdirectory: "Fixtures")
    )
    let file = try JSONDecoder().decode(SharedCasesFile.self, from: Data(contentsOf: url))
    #expect(file.cases.count >= 11)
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
        shared.boardFresh ? .fresh(board, readAt: now) : .stale(board, readAt: now.addingTimeInterval(-120), problem: nil)
      let tickets: [TicketQueue.Ticket] = try shared.tickets.map { raw in
        TicketQueue.Ticket(
          key: TicketKey(raw.key), title: raw.title, url: URL(string: raw.url),
          isStarted: raw.state == "started", priority: Open(raw.priority),
          createdAt: try #require(iso.date(from: raw.createdAt)), isReady: raw.ready,
          dependsOn: raw.dependsOn.map { .init(key: TicketKey($0.key), state: Open($0.state)) }
        )
      }
      let failure = try shared.queueFailure.map { TicketQueue.Failure(at: try #require(iso.date(from: $0.at)), reason: $0.reason) }
      let backlog = shared.backlog ?? SharedBacklog(count: 0, complete: true)
      let queue = TicketQueue(
        answer: .init(
          at: answerAt, tickets: tickets, isComplete: shared.complete,
          backlogCount: backlog.count, isBacklogComplete: backlog.complete
        ),
        failure: failure, isAsking: false, canRefreshFrom: nil, source: shared.source
      )
      let queueState: ScreenState<TicketQueue> =
        shared.queueFailed == true ? .stale(queue, readAt: answerAt, problem: .offline) : .fresh(queue, readAt: now)
      let projection = BoardProjection.make(board: boardState, queue: queueState, now: now)

      #expect(projection.isCurrent == shared.expected.current, "\(shared.name): current")
      #expect(projection.isComplete == shared.expected.complete, "\(shared.name): complete")
      #expect(projection.backlogText == (shared.expected.backlogText ?? "none"), "\(shared.name): backlogText")
      #expect(projection.inProgressCount == shared.expected.inProgress, "\(shared.name): inProgress")
      #expect(projection.isCurrent ? projection.wasReadyCount == 0 : projection.readyCount == 0)
      if !projection.isCurrent || !projection.isComplete {
        #expect(!projection.notices.isEmpty, "\(shared.name): expected status notice")
      }

      let shownReady = projection.columns[BoardColumn.ready.rawValue]
      #expect(shownReady.count == shared.expected.ready.count, "\(shared.name): ready column count")
      #expect((projection.readyCount + projection.wasReadyCount) == shared.expected.ready.count)
      for (actual, exp) in zip(shownReady, shared.expected.ready) {
        #expect(actual.id.rawValue == exp.key)
        #expect(actual.kind == .queue(exp.state))
        #expect(actual.stateWord == exp.state.word)
        #expect(actual.url?.absoluteString == exp.url)
        #expect(actual.doneDependencies == exp.done)
        #expect(actual.holdsUp.map(\.rawValue) == exp.holdsUp)
      }

      let orderByKey = Dictionary(uniqueKeysWithValues: shared.tickets.enumerated().map { (TicketKey($1.key), $0) })
      let shownWaiting = (projection.columns[BoardColumn.waiting.rawValue] + projection.columns[BoardColumn.later.rawValue])
        .sorted { (orderByKey[$0.id] ?? 0) < (orderByKey[$1.id] ?? 0) }
      #expect(projection.waitingCount == shared.expected.waiting.count, "\(shared.name): waiting count")
      #expect(shownWaiting.count == shared.expected.waiting.count, "\(shared.name): waiting columns count")
      for (actual, exp) in zip(shownWaiting, shared.expected.waiting) {
        #expect(actual.id.rawValue == exp.key)
        #expect(actual.kind == .queue(exp.state))
        #expect(actual.stateWord == exp.state.word)
        #expect(actual.url?.absoluteString == exp.url)
        #expect(actual.doneDependencies == exp.done)
        #expect(actual.circle.map(\.rawValue) == exp.circle)
        #expect(actual.holdsUp.map(\.rawValue) == exp.holdsUp)
        #expect(actual.blockers.count == exp.blockers.count)
        for (bActual, bExp) in zip(actual.blockers, exp.blockers) {
          let shownInQueue = projection.cardsByID[bActual.key].map { $0.column.rawValue >= BoardColumn.ready.rawValue } ?? false
          #expect(bActual.key.rawValue == bExp.key && shownInQueue == bExp.shown && bActual.state == bExp.state && bActual.says == bExp.says)
        }
        #expect(actual.column == .waiting || actual.column == .later)
      }
    }
  }

  /// Why: signing out or losing access on either read must immediately clear both datasets from the projection.
  @Test func accessRefusalFromEitherSourceClearsEverything() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let record = ItemRecord(
      id: "item-1", ticket: "TK-1", title: "Private work", startedAt: now,
      facts: ItemFacts(state: .known(.running), lastChange: now, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))])
    )
    let board = Board(project: "secret", asOf: now, records: [record], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let ticket = TicketQueue.Ticket(
      key: "TK-2", title: "Private ticket", url: URL(string: "https://linear.app/example/issue/TK-2"),
      isStarted: false, priority: .known(.high), createdAt: now, isReady: true, dependsOn: []
    )
    let queue = TicketQueue(
      answer: .init(at: now, tickets: [ticket], isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )

    let boardSignedOut = BoardProjection.make(board: .failed(.signedOut), queue: .fresh(queue, readAt: now), now: now)
    #expect(boardSignedOut.phase == .failed(SourceProblem.signedOut.text))
    #expect(boardSignedOut.isEmpty && boardSignedOut.columns.allSatisfy(\.isEmpty) && boardSignedOut.projectName == nil)

    let queueGone = BoardProjection.make(board: .fresh(board, readAt: now), queue: .failed(.gone), now: now)
    #expect(queueGone.phase == .failed(SourceProblem.gone.text))
    #expect(queueGone.isEmpty && queueGone.columns.allSatisfy(\.isEmpty) && queueGone.projectName == nil)
  }

  /// Why: an empty to-do list with remaining backlog must not say all done, and missing tracker source must report no tracker.
  @Test func emptyQueueWithBacklogAndNoTrackerStates() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let emptyBoard = Board(project: "demo", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)

    let withBacklog = TicketQueue(
      answer: .init(at: now, tickets: [], isComplete: true, backlogCount: 12, isBacklogComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    let backlogProj = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(withBacklog, readAt: now), now: now)
    #expect(backlogProj.phase == .noTicketsToDo && backlogProj.backlogText == "12" && backlogProj.trackerName == "Linear")

    let noTrackerQueue = TicketQueue(answer: nil, failure: nil, isAsking: false, canRefreshFrom: nil, source: nil)
    let noTrackerProj = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(noTrackerQueue, readAt: now), now: now)
    #expect(noTrackerProj.phase == .noTracker)

    let unansweredLinear = TicketQueue(answer: nil, failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear")
    let unansweredProj = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(unansweredLinear, readAt: now), now: now)
    #expect(unansweredProj.phase == .content && unansweredProj.notices.contains { $0.id == "answer-missing" && $0.message.contains("Linear") })
  }

  /// Why: open approvals without a matching work card must appear in Needs you and prevent announcing done.
  @Test func unmatchedApprovalsAppearInNeedsYouAndBlockAllDone() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let orphan = ApprovalSummary(id: "appr-1", item: nil, title: "Release gate", askedAt: now, critical: .unknown, digest: "sha256:11", isDecidable: true)
    let offPage = ApprovalSummary(id: "appr-2", item: "item-older", title: "Older item merge", askedAt: now, critical: .notCritical, digest: "sha256:22", isDecidable: true)
    let board = Board(project: "demo", asOf: now, records: [], hasOlder: true, approvals: [orphan, offPage], knowsAllApprovals: true)
    let emptyQueue = TicketQueue(
      answer: .init(at: now, tickets: [], isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )

    let projection = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(emptyQueue, readAt: now), now: now)
    #expect(projection.phase == .content)
    #expect(projection.columns[BoardColumn.needsYou.rawValue].map(\.id) == ["appr-1", "appr-2"])
    #expect(projection.cardsByID["appr-1"]?.kind == .approval(orphan))
    #expect(projection.cardsByID["appr-2"]?.kind == .approval(offPage))
  }

  /// Why: active and tracker-started tickets that still depend on open tickets must keep their blockers and edges.
  @Test func activeAndStartedTicketsKeepBlockersAndEdges() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let activeRecord = ItemRecord(
      id: "item-2", ticket: "TK-2", title: "Active dependent", startedAt: now,
      facts: ItemFacts(state: .known(.running), lastChange: now, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))])
    )
    let board = Board(project: "demo", asOf: now, records: [activeRecord], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: now, tickets: [
        .init(key: "TK-1", title: "Open prerequisite", url: nil, isStarted: false, priority: .known(.urgent), createdAt: now, isReady: true, dependsOn: []),
        .init(key: "TK-2", title: "Active dependent", url: nil, isStarted: false, priority: .known(.high), createdAt: now, isReady: false, dependsOn: [.init(key: "TK-1", state: .known(.open))]),
        .init(key: "TK-3", title: "Started dependent", url: nil, isStarted: true, priority: .known(.medium), createdAt: now, isReady: false, dependsOn: [.init(key: "TK-1", state: .known(.open))]),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )

    let projection = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(queue, readAt: now), now: now)
    #expect(projection.cardsByID["TK-2"]?.blockers.map(\.key) == ["TK-1"])
    #expect(projection.cardsByID["TK-3"]?.blockers.map(\.key) == ["TK-1"])
    #expect(Set(projection.edges) == [
      BoardEdge(from: "TK-1", to: "TK-2", isTrouble: false),
      BoardEdge(from: "TK-1", to: "TK-3", isTrouble: false),
    ])
    let scene = BoardLayout.buildScene(for: projection, geometry: .forWidth(1280))
    #expect(scene.routes.count == 2)
    #expect(BoardWalker.step(.back, from: "TK-2", in: scene, trail: [])?.target == "TK-1")
    #expect(BoardWalker.step(.ahead, from: "TK-1", in: scene, trail: [])?.target == "TK-2")
  }

  /// Why: advancing the clock past 60s on unchanged .fresh states must degrade readiness, item promises, and notices.
  @Test func clockAdvancesPastFreshnessDeadlineProducesStaleNoticesAndHistoricalReadiness() {
    let t0 = Date(timeIntervalSince1970: 1_767_528_000)
    let runningRecord = ItemRecord(
      id: "item-1", ticket: "TK-1", title: "Running", startedAt: t0,
      facts: ItemFacts(state: .known(.running), lastChange: t0, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))])
    )
    let board = Board(project: "demo", asOf: t0, records: [runningRecord], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: t0, tickets: [
        .init(key: "TK-2", title: "Ready at t0", url: nil, isStarted: false, priority: .known(.high), createdAt: t0, isReady: true, dependsOn: [])
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )

    let expired = BoardProjection.make(
      board: .fresh(board, readAt: t0), queue: .fresh(queue, readAt: t0), now: t0.addingTimeInterval(61)
    )
    #expect(!expired.isCurrent && expired.readyCount == 0 && expired.wasReadyCount == 1)
    #expect(expired.notices.contains { $0.id == "board-stale" })
    #expect(expired.notices.contains { $0.id == "queue-stale" })
    if case .work(_, _, let next) = expired.cardsByID["TK-1"]?.kind {
      #expect(!next.contains("Nobody has to do anything"))
    } else { Issue.record("Expected work card") }
  }

  /// Why: loading, failed, stale, and incomplete states must never masquerade as "all done".
  @Test func loadingFailedStaleAndIncompletePrecedence() {
    let now = Date(timeIntervalSince1970: 1_767_528_000)
    let emptyBoard = Board(project: "demo", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let completeEmptyQueue = TicketQueue(
      answer: .init(at: now, tickets: [], isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )

    #expect(BoardProjection.make(board: .loading, queue: .loading, now: now).phase == .loading)
    if case .failed = BoardProjection.make(board: .failed(.offline), queue: .failed(.offline), now: now).phase {
    } else { Issue.record("Expected failed phase") }

    let incompleteQueue = TicketQueue(
      answer: .init(at: now, tickets: [], isComplete: false), failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    let incomplete = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(incompleteQueue, readAt: now), now: now)
    #expect(incomplete.phase == .content && incomplete.notices.contains { $0.id == "answer-incomplete" })

    let partialApprovalsBoard = Board(project: "demo", asOf: now, records: [], hasOlder: false, approvals: nil, knowsAllApprovals: false)
    let partialApprovals = BoardProjection.make(board: .fresh(partialApprovalsBoard, readAt: now), queue: .fresh(completeEmptyQueue, readAt: now), now: now)
    #expect(partialApprovals.phase == .content && partialApprovals.notices.contains { $0.id == "approvals-incomplete" })

    let allDone = BoardProjection.make(board: .fresh(emptyBoard, readAt: now), queue: .fresh(completeEmptyQueue, readAt: now), now: now)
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
