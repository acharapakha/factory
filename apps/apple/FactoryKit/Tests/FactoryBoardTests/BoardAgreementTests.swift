import FactoryBoard
import FactoryModel
#if DEBUG
  import FactoryStandIn
#endif
import Foundation
import Testing

@testable import FactoryAPI

private struct SharedCasesFile: Decodable { let cases, malformed: [SharedCase] }
private struct SharedBoardItem: Decodable { let key, status: String; let title: String? }
private struct ExpectedBlocker: Decodable { let key: String; let shown: Bool; let state: BoardBlockerState; let says: String }
private struct ExpectedReady: Decodable { let key: String; let state: BoardQueueState; let url: String?; let done: Int; let holdsUp: [String] }
private struct ExpectedWaiting: Decodable {
  let key: String; let state: BoardQueueState; let url: String?; let done: Int
  let circle, holdsUp: [String]; let blockers: [ExpectedBlocker]
}
private struct ExpectedQueue: Decodable {
  let current, complete: Bool; let backlogText: String?; let inProgress: Int
  let startedLooks: [String]?
  let ready: [ExpectedReady]; let waiting: [ExpectedWaiting]
}
private struct SharedCase: Decodable {
  let name, source: String
  let now, answerAt: Date
  let boardFresh, complete: Bool
  let queueFailed: Bool?
  let backlog: Wire.TicketList.Backlog?
  let queueFailure: Wire.TicketQueue.Failure?
  let boardItems: [SharedBoardItem]
  let tickets: [Wire.TicketList.Ticket]
  let expected: ExpectedQueue

  var wire: Wire.TicketQueue {
    let list = Wire.TicketList(tickets: tickets, complete: complete, backlog: backlog ?? .init(count: 0, complete: true))
    return .init(projectId: "proj-1", source: source, asking: false, refreshFrom: nil,
                 answer: .init(at: answerAt, list: list), failure: queueFailure)
  }
}

/// Why: the production Swift projection and the web board must run on identical wire-shaped inputs
/// and agree on displayed columns, counts, readiness, active work, blockers, circles, stale/failed states, and links.
@Suite("Shared Board Agreement")
struct BoardAgreementTests {
  private static let refNow = Date(timeIntervalSince1970: 1_767_528_000)

  private static func board(
    at: Date = refNow, records: [ItemRecord] = [], hasOlder: Bool = false,
    approvals: [ApprovalSummary]? = [], knowsAll: Bool = true
  ) -> Board {
    Board(project: "demo", asOf: at, records: records, hasOlder: hasOlder, approvals: approvals, knowsAllApprovals: knowsAll)
  }

  private static func queue(
    at: Date? = refNow, tickets: [TicketQueue.Ticket] = [], complete: Bool = true,
    backlogCount: Int = 0, backlogComplete: Bool = true, source: String? = "linear"
  ) -> TicketQueue {
    TicketQueue(
      answer: at.map { .init(at: $0, tickets: tickets, isComplete: complete, backlogCount: backlogCount, isBacklogComplete: backlogComplete) },
      failure: nil, isAsking: false, canRefreshFrom: nil, source: source
    )
  }

  @Test func productionProjectionAgreesWithSharedCases() throws {
    let url = try #require(Bundle.module.url(forResource: "board-cases", withExtension: "json", subdirectory: "Fixtures"))
    let file = try Transport.decoder.decode(SharedCasesFile.self, from: Data(contentsOf: url))
    #expect(file.cases.count >= 11 && !file.malformed.isEmpty)

    for shared in file.cases + file.malformed {
      let (now, answerAt) = (shared.now, shared.answerAt)
      let records = shared.boardItems.enumerated().map { idx, item in
        ItemRecord(id: ItemID("item-\(idx)"), ticket: TicketKey(item.key), title: item.title, startedAt: answerAt,
                   facts: ItemFacts(state: Open(item.status), lastChange: answerAt))
      }
      let b = Self.board(at: now, records: records)
      let boardState: ScreenState<Board> = shared.boardFresh ? .fresh(b, readAt: now) : .stale(b, readAt: now.addingTimeInterval(-120), problem: nil)
      let q = try TicketQueue(shared.wire)
      let queueState: ScreenState<TicketQueue> = shared.queueFailed == true ? .stale(q, readAt: answerAt, problem: .offline) : .fresh(q, readAt: now)
      let projection = BoardProjection.make(board: boardState, queue: queueState, now: now)

      #expect(projection.isCurrent == shared.expected.current, "\(shared.name): current")
      #expect(projection.isComplete == shared.expected.complete, "\(shared.name): complete")
      #expect(projection.backlogText == (shared.expected.backlogText ?? "none"), "\(shared.name): backlogText")
      #expect(projection.inProgressCount == shared.expected.inProgress, "\(shared.name): inProgress")
      for ticket in shared.tickets where ticket.state == .known(.started) {
        let card = try #require(projection.cardsByID[TicketKey(ticket.key)])
        if let record = records.first(where: { $0.ticket.rawValue == ticket.key }) {
          guard case .work(let id, _, _) = card.kind else { Issue.record("Missing work for \(ticket.key)"); continue }
          #expect(id == record.id && card.outsideTitle?.text == record.title)
        } else {
          #expect(card.kind == .trackerInProgress && card.outsideTitle?.text == ticket.title)
        }
        #expect(card.url?.absoluteString == ticket.url)
        let saysLook = card.stateWord == BoardQueueState.look.word || card.ticketNote == "The ticket with this key needs attention."
        #expect(saysLook == (shared.expected.startedLooks ?? []).contains(ticket.key), "\(shared.name): look at \(ticket.key)")
      }
      for record in records where record.facts.state == .known(.running) {
        let work = try #require(projection.cardsByID.values.first {
          if case .work(let id, _, _) = $0.kind { return id == record.id }
          return false
        })
        if shared.tickets.contains(where: { $0.key == record.ticket.rawValue && $0.state == .known(.unstarted) }) {
          #expect(work.id != record.ticket && work.url == nil && work.holdsUp.isEmpty)
        }
      }
      #expect(projection.isCurrent ? projection.wasReadyCount == 0 : projection.readyCount == 0)
      if !projection.isCurrent || !projection.isComplete { #expect(!projection.notices.isEmpty, "\(shared.name): notice") }

      let shownReady = projection.columns[BoardColumn.ready.rawValue]
      #expect(shownReady.count == shared.expected.ready.count && (projection.readyCount + projection.wasReadyCount) == shared.expected.ready.count)
      for (actual, exp) in zip(shownReady, shared.expected.ready) {
        #expect(actual.id.rawValue == exp.key && actual.kind == .queue(exp.state) && actual.stateWord == exp.state.word)
        #expect(actual.url?.absoluteString == exp.url && actual.doneDependencies == exp.done && actual.holdsUp.map(\.rawValue) == exp.holdsUp)
      }

      let shownWaiting = projection.columns[BoardColumn.waiting.rawValue] + projection.columns[BoardColumn.later.rawValue]
      #expect(projection.waitingCount == shared.expected.waiting.count && shownWaiting.count == shared.expected.waiting.count)
      for (actual, exp) in zip(shownWaiting, shared.expected.waiting) {
        #expect(actual.id.rawValue == exp.key && actual.kind == .queue(exp.state) && actual.stateWord == exp.state.word)
        #expect(actual.url?.absoluteString == exp.url && actual.doneDependencies == exp.done)
        #expect(actual.circle.map(\.rawValue) == exp.circle && actual.holdsUp.map(\.rawValue) == exp.holdsUp)
        #expect(actual.blockers.count == exp.blockers.count && (actual.column == .waiting || actual.column == .later))
        for (bActual, bExp) in zip(actual.blockers, exp.blockers) {
          let shownInQueue = projection.cardsByID[bActual.key].map { $0.column.rawValue >= BoardColumn.ready.rawValue } ?? false
          #expect(bActual.key.rawValue == bExp.key && shownInQueue == bExp.shown && bActual.state == bExp.state && bActual.says == bExp.says)
        }
      }
    }
  }

  /// Why: signing out or losing access on either read must immediately clear both datasets from the projection.
  @Test func accessRefusalFromEitherSourceClearsEverything() {
    let now = Self.refNow
    let rec = ItemRecord(id: "item-1", ticket: "TK-1", title: "Private work", startedAt: now,
                         facts: ItemFacts(state: .known(.running), lastChange: now, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))]))
    let t = TicketQueue.Ticket(key: "TK-2", title: "Private ticket", url: URL(string: "https://linear.app/example/issue/TK-2"),
                               isStarted: false, priority: .known(.high), createdAt: now, isReady: true, dependsOn: [])
    let boardSignedOut = BoardProjection.make(board: .failed(.signedOut), queue: .fresh(Self.queue(tickets: [t]), readAt: now), now: now)
    #expect(boardSignedOut.phase == .failed(SourceProblem.signedOut.text) && boardSignedOut.isEmpty && boardSignedOut.projectName == nil)

    let queueGone = BoardProjection.make(board: .fresh(Self.board(records: [rec]), readAt: now), queue: .failed(.gone), now: now)
    #expect(queueGone.phase == .failed(SourceProblem.gone.text) && queueGone.isEmpty && queueGone.projectName == nil)
  }

  /// Why: an empty to-do list with remaining backlog must not say all done, and missing tracker source must report no tracker.
  @Test func emptyQueueWithBacklogAndNoTrackerStates() {
    let now = Self.refNow
    let b = Self.board()
    let backlogProj = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(backlogCount: 12), readAt: now), now: now)
    #expect(backlogProj.phase == .noTicketsToDo && backlogProj.backlogText == "12" && backlogProj.trackerName == "Linear")

    let noTrackerProj = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(at: nil, source: nil), readAt: now), now: now)
    #expect(noTrackerProj.phase == .noTracker)

    let unansweredProj = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(at: nil, source: "linear"), readAt: now), now: now)
    #expect(unansweredProj.countText(for: .inProgress) == "unknown")
    #expect(unansweredProj.phase == .content && unansweredProj.notices.contains { $0.id == "answer-missing" && $0.message.contains("Linear") })
  }

  /// Why: open approvals without a matching work card must appear in Needs you and prevent announcing done.
  @Test func unmatchedApprovalsAppearInNeedsYouAndBlockAllDone() {
    let now = Self.refNow
    let orphan = ApprovalSummary(id: "appr-1", item: nil, title: "Release gate", askedAt: now, critical: .unknown, digest: "sha256:11", isDecidable: true)
    let offPage = ApprovalSummary(id: "appr-2", item: "item-older", title: "Older item merge", askedAt: now, critical: .notCritical, digest: "sha256:22", isDecidable: true)
    let b = Self.board(hasOlder: true, approvals: [orphan, offPage])
    let projection = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(), readAt: now), now: now)
    #expect(projection.phase == .content && projection.columns[BoardColumn.needsYou.rawValue].map(\.id) == ["appr-1", "appr-2"])
    #expect(projection.cardsByID["appr-1"]?.kind == .approval(orphan) && projection.cardsByID["appr-2"]?.kind == .approval(offPage))
  }

  /// Why: active and tracker-started tickets that still depend on open tickets must keep their blockers, lines, and walking.
  @Test func activeAndStartedTicketsKeepBlockersAndEdges() {
    let now = Self.refNow
    let rec = ItemRecord(id: "item-2", ticket: "TK-2", title: "Active dependent", startedAt: now,
                         facts: ItemFacts(state: .known(.running), lastChange: now, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))]))
    let q = Self.queue(tickets: [
      .init(key: "TK-1", title: "Open prerequisite", url: nil, isStarted: false, priority: .known(.urgent), createdAt: now, isReady: true, dependsOn: []),
      .init(key: "TK-2", title: "Active dependent", url: nil, isStarted: true, priority: .known(.high), createdAt: now, isReady: false, dependsOn: [.init(key: "TK-1", state: .known(.open))]),
      .init(key: "TK-3", title: "Started dependent", url: nil, isStarted: true, priority: .known(.medium), createdAt: now, isReady: false, dependsOn: [.init(key: "TK-1", state: .known(.open))]),
    ])
    let projection = BoardProjection.make(board: .fresh(Self.board(records: [rec]), readAt: now), queue: .fresh(q, readAt: now), now: now)
    #expect(projection.inProgressCount == 2 && projection.cardsByID["TK-3"]?.kind == .trackerInProgress)
    if case .work(let id, _, _) = projection.cardsByID["TK-2"]?.kind { #expect(id == rec.id) }
    else { Issue.record("Expected the started ticket to use its work card") }
    #expect(projection.cardsByID["TK-2"]?.blockers.map(\.key) == ["TK-1"] && projection.cardsByID["TK-3"]?.blockers.map(\.key) == ["TK-1"])
    #expect(Set(projection.edges) == [BoardEdge(from: "TK-1", to: "TK-2", isTrouble: false), BoardEdge(from: "TK-1", to: "TK-3", isTrouble: false)])
    let scene = BoardLayout.buildScene(for: projection, geometry: .forWidth(1280))
    #expect(scene.routes.count == 2 && BoardWalker.step(.back, from: "TK-2", in: scene, trail: [])?.target == "TK-1")
    #expect(BoardWalker.step(.ahead, from: "TK-1", in: scene, trail: [])?.target == "TK-2")
  }

  /// Neither equal nor different titles prove that work belongs to the ticket now using its key.
  @Test(arguments: ["Replacement", "Original", nil] as [String?])
  func startedTicketIsDescribedByKey(_ title: String?) throws {
    let now = Self.refNow
    let rec = ItemRecord(id: "item-1", ticket: "OLD-1", title: title, startedAt: now, facts: ItemFacts(state: .known(.running)))
    let link = URL(string: "https://linear.app/example/issue/OLD-1")
    let q = Self.queue(tickets: [
      .init(key: "NEW-1", title: "Original", url: nil, isStarted: true, priority: .known(.high), createdAt: now,
            isReady: true, dependsOn: []),
      .init(key: "OLD-1", title: "Replacement", url: link, isStarted: true, priority: .known(.high), createdAt: now,
            isReady: false, dependsOn: [.init(key: "NEW-1", state: .known(.open))]),
    ])
    let p = BoardProjection.make(board: .fresh(Self.board(records: [rec]), readAt: now), queue: .fresh(q, readAt: now), now: now)
    let work = try #require(p.cardsByID["OLD-1"])
    guard case .work(let id, _, _) = work.kind else { Issue.record("Expected work at the shared key"); return }
    #expect(id == rec.id && work.outsideTitle?.text == title)
    #expect(p.cardsByID.count == 2 && p.readyCount == 0 && p.phase == .content)
    #expect(work.url == link && work.blockers.map(\.key) == ["NEW-1"])
    #expect(work.ticketNote == (title == "Original" ? "The ticket with this key has a different title." : nil))
    #expect(p.edges == [BoardEdge(from: "NEW-1", to: "OLD-1", isTrouble: false)])
  }

#if DEBUG
  /// Why: an approval that stood on a card beside its item was read as two things to do, and no two screens counted alike.
  @Test func anItemAndItsRequestAreOneCardAndEachScreenCountsTheSame() async throws {
    let now = Self.refNow
    let source = StandInSource(.everyday, pace: 0, now: { now })
    let (b, q) = (try await source.board(), try await source.queue(.whenOld))
    for state in [ScreenState.fresh(b, readAt: now), .stale(b, readAt: now - 90, problem: .offline)] {
      let p = BoardProjection.make(board: state, queue: .fresh(q, readAt: now), now: now)
      let cards = p.columns[BoardColumn.needsYou.rawValue]
      #expect(b.needsYouCount == 7 && cards.count == 7 && p.countText(for: .needsYou) == "7")
      #expect(Set(p.cardsByID.values.map(\.outsideTitle)).count == p.cardsByID.count)
      let critical = try #require(p.cardsByID["LIB-41"])
      #expect(critical.stateWord == "Critical" && critical.tone == .danger && critical.kind == .approval(b.approvals[0]))
      #expect(p.cardsByID["LIB-42"]?.stateWord == "Needs you" && p.cardsByID["LIB-42"]?.kind == .approval(b.approvals[1]))
      #expect((p.startHold != nil) == state.isFresh)
    }
  }
#endif

  /// Two requests of one item lead to its page, where both are listed, and the critical one gives the card its look.
  @Test func severalRequestsOfOneItemShareItsCard() {
    let now = Self.refNow
    let rec = ItemRecord(id: "item-1", ticket: "TK-1", title: "Work", startedAt: now, facts: ItemFacts(state: .known(.running)))
    let first = ApprovalSummary(id: "appr-1", item: rec.id, title: "Publish", askedAt: now, critical: .critical([]), digest: "d", isDecidable: true)
    let last = ApprovalSummary(id: "appr-2", item: rec.id, title: "Read", askedAt: now - 60, critical: .notCritical, digest: "e", isDecidable: true)
    let b = Self.board(records: [rec], approvals: [last, first])
    let p = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(), readAt: now), now: now)
    let cards = p.columns[BoardColumn.needsYou.rawValue]
    #expect(cards.map(\.id) == ["TK-1"] && cards.count == b.needsYouCount)
    guard case .work(let id, _, _) = cards.first?.kind else { Issue.record("Expected the item"); return }
    #expect(id == rec.id && b.item(id)?.approvals == [first, last])
    #expect(cards.first?.stateWord == "Critical" && cards.first?.tone == .danger)
  }

  /// Why: "Waits for TK-2" hides that TK-2 was cancelled, so that the wait never ends without a person.
  @Test func aShortReasonNamesTheBlockerToLookAt() throws {
    let now = Self.refNow
    func reason(_ dependencies: [TicketQueue.Ticket.Dependency]) -> String? {
      let q = Self.queue(tickets: [.init(key: "TK-1", title: "One", url: nil, isStarted: false, priority: .known(.high),
                                         createdAt: now, isReady: false, dependsOn: dependencies)])
      return BoardProjection.make(board: .fresh(Self.board(), readAt: now), queue: .fresh(q, readAt: now), now: now)
        .cardsByID["TK-1"]?.shortReason
    }
    let open = TicketQueue.Ticket.Dependency(key: "TK-3", state: .known(.open))
    #expect(reason([open]) == "Waits for TK-3")
    #expect(reason([open, .init(key: "TK-2", state: .known(.cancelled))])
      == "TK-2: Cancelled, so it was never done. Somebody should look.")
  }

  /// Why: the badge counted one where the board had two cards. Without a card for the item each request stands alone.
  @Test func requestsOfAnItemThatIsNotListedCountEach() {
    let now = Self.refNow
    let requests = ["appr-1", "appr-2"].map {
      ApprovalSummary(id: ApprovalID($0), item: "item-9", title: "Same", askedAt: now, critical: .notCritical, digest: "d", isDecidable: true)
    }
    let b = Self.board(approvals: requests)
    let p = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(), readAt: now), now: now)
    #expect(b.needsYouCount == 2 && p.columns[BoardColumn.needsYou.rawValue].count == 2)
  }

  /// Why: the board had its own table of the tracker's failures, and showed the code of one that it didn't know.
  @Test func aTrackerFailureIsSaidInWords() {
    let now = Self.refNow
    let failure = TicketQueue.Failure(at: now, reason: "new_tracker_code")
    for answer in [Self.queue().answer, nil] {
      let q = TicketQueue(answer: answer, failure: failure, isAsking: false, canRefreshFrom: nil, source: "linear")
      let p = BoardProjection.make(board: .fresh(Self.board(), readAt: now), queue: .fresh(q, readAt: now), now: now)
      let said = p.notices.map(\.message) + [String(describing: p.phase)]
      #expect(said.contains { $0.contains(failure.text) } && !said.contains { $0.contains("new_tracker_code") }, "\(said)")
    }
  }

  /// A started ticket may still need a person, whether or not its factory work is on this page.
  @Test(arguments: [TicketQueue.Ticket.Dependency.State.cancelled, .unknown])
  func startedIssuesAreNamed(_ state: TicketQueue.Ticket.Dependency.State) {
    let now = Self.refNow
    let rec = ItemRecord(id: "item-1", ticket: "TK-1", title: "One", startedAt: now, facts: ItemFacts(state: .known(.running)))
    let q = Self.queue(tickets: [
      .init(key: "TK-1", title: "One", url: nil, isStarted: true, priority: .known(.high), createdAt: now,
            isReady: false, dependsOn: [.init(key: "TK-2", state: .known(.open))]),
      .init(key: "TK-2", title: "Two", url: nil, isStarted: true, priority: .known(.high), createdAt: now,
            isReady: false, dependsOn: [.init(key: "TK-1", state: .known(.open))]),
      .init(key: "TK-3", title: "Three", url: nil, isStarted: true, priority: .known(.high), createdAt: now,
            isReady: false, dependsOn: [.init(key: "TK-4", state: .known(state))]),
    ])
    let board = Self.board(records: [rec])
    let p = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(q, readAt: now), now: now)
    #expect(p.phase == .content && p.readyCount == 0 && p.inProgressCount == 3)
    #expect(p.cardsByID.count == 3 && p.cardsByID["TK-1"]?.stateWord == board.items.first?.status.attention.word)
    #expect(p.cardsByID["TK-1"]?.ticketNote == "The ticket with this key needs attention.")
    #expect(p.cardsByID["TK-1"]?.accessibilityDescription.contains("These tickets wait for each other") == true)
    #expect(p.cardsByID["TK-2"]?.stateWord == "Needs a look" && p.cardsByID["TK-3"]?.stateWord == "Needs a look")
    // The ticket's own page says the same, also about a circle, which one ticket alone doesn't show.
    for key: TicketKey in ["TK-2", "TK-3"] {
      let card = BoardProjection.ticket(key, board: .fresh(board, readAt: now), queue: .fresh(q, readAt: now), now: now)
      #expect(card == p.cardsByID[key])
    }
  }

  /// Why: advancing the clock past 60s on unchanged .fresh states must degrade readiness, item promises, and notices.
  @Test func clockAdvancesPastFreshnessDeadlineProducesStaleNoticesAndHistoricalReadiness() {
    let t0 = Self.refNow
    let rec = ItemRecord(id: "item-1", ticket: "TK-1", title: "Running", startedAt: t0,
                         facts: ItemFacts(state: .known(.running), lastChange: t0, stage: "implement", tasks: [.init(state: "running", phase: .known(.inTurn))]))
    let q = Self.queue(at: t0, tickets: [.init(key: "TK-2", title: "Ready at t0", url: nil, isStarted: false, priority: .known(.high), createdAt: t0, isReady: true, dependsOn: [])])
    let later = t0.addingTimeInterval(61)
    let held = BoardProjection.make(board: .fresh(Self.board(at: later), readAt: later), queue: .fresh(q, readAt: t0), now: later)
    #expect(!held.isCurrent && held.wasReadyCount == 1 && held.notices.map(\.id) == ["queue-stale"])
    let expired = BoardProjection.make(board: .fresh(Self.board(at: t0, records: [rec]), readAt: t0), queue: .fresh(q, readAt: t0), now: t0.addingTimeInterval(61))
    #expect(!expired.isCurrent && expired.readyCount == 0 && expired.wasReadyCount == 1)
    #expect(expired.notices.contains { $0.id == "board-stale" } && expired.notices.contains { $0.id == "queue-stale" })
    if case .work(_, _, let next) = expired.cardsByID["TK-1"]?.kind { #expect(!next.contains("Nobody has to do anything")) }
    else { Issue.record("Expected work card") }
  }

  /// Why: loading, failed, stale, and incomplete states must never masquerade as "all done".
  @Test func loadingFailedStaleAndIncompletePrecedence() {
    let now = Self.refNow
    let b = Self.board()
    let q = Self.queue()
    #expect(BoardProjection.make(board: .loading, queue: .loading, now: now).phase == .loading)
    if case .failed = BoardProjection.make(board: .failed(.offline), queue: .failed(.offline), now: now).phase {} else { Issue.record("Expected failed") }
    let incomplete = BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(Self.queue(complete: false), readAt: now), now: now)
    #expect(incomplete.countText(for: .inProgress) == "0+")
    #expect(incomplete.phase == .content && incomplete.notices.contains { $0.id == "answer-incomplete" })
    let partial = BoardProjection.make(board: .fresh(Self.board(approvals: nil, knowsAll: false), readAt: now), queue: .fresh(q, readAt: now), now: now)
    #expect(partial.phase == .content && partial.notices.contains { $0.id == "approvals-incomplete" })
    #expect(BoardProjection.make(board: .fresh(b, readAt: now), queue: .fresh(q, readAt: now), now: now).phase == .allDone)
  }

  /// Why: ticket links must match the tracker's origin, normalizing the default HTTPS port 443.
  @Test func trackerLinkValidationNormalizesDefaultPort() {
    let (normal, port443) = (URL(string: "https://linear.app/team/issue/TK-1"), URL(string: "https://LINEAR.APP:443/team/issue/TK-1"))
    #expect(Tracker.link(normal, source: "linear") == normal && Tracker.link(port443, source: "linear") == port443)
    for bad in ["https://linear.app:8443/x", "http://linear.app/x", "https://linear.app.evil.example/x", "https://user@linear.app/x"] {
      #expect(Tracker.link(URL(string: bad), source: "linear") == nil)
    }
    #expect(Tracker.link(normal, source: nil) == nil && Tracker.link(normal, source: "other") == nil)
  }
}
