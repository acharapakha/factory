import CoreGraphics
import FactoryBoard
import FactoryModel
import Foundation
import Testing

@Suite("Board Layout, Walking, Accessibility, and Speed")
struct BoardLayoutTests {
  private static let referenceNow = Date(timeIntervalSince1970: 1_767_528_000)

  private static func makeTicket(
    _ key: String, priority: TicketQueue.Ticket.Priority = .medium,
    started: Bool = false, deps: [(String, TicketQueue.Ticket.Dependency.State)] = []
  ) -> TicketQueue.Ticket {
    let dependencies = deps.map { TicketQueue.Ticket.Dependency(key: TicketKey($0.0), state: .known($0.1)) }
    return TicketQueue.Ticket(
      key: TicketKey(key), title: "Ticket \(key)", url: URL(string: "https://linear.app/example/issue/\(key)"),
      isStarted: started, priority: .known(priority), createdAt: referenceNow.addingTimeInterval(-3_600),
      isReady: !started && dependencies.allSatisfy { $0.state == .known(.closed) }, dependsOn: dependencies
    )
  }

  /// Test-only generator producing 500 tickets with 1,500 visible dependencies.
  private static func stressInputs(ticketCount: Int, dependencyCount: Int) -> (Board, TicketQueue) {
    var depsByIndex = Array(repeating: [TicketQueue.Ticket.Dependency](), count: ticketCount)
    var added = 0
    for to in 1..<ticketCount where added < dependencyCount {
      var step = 1
      while step <= to && added < dependencyCount && depsByIndex[to].count < 4 {
        depsByIndex[to].append(.init(key: TicketKey("S-\(to - step)"), state: .known(.open)))
        added += 1
        step += 1
      }
    }
    let tickets = (0..<ticketCount).map { i in
      TicketQueue.Ticket(
        key: TicketKey("S-\(i)"), title: "Work ticket \(i)",
        url: URL(string: "https://linear.app/example/issue/S-\(i)"), isStarted: false,
        priority: .known(TicketQueue.Ticket.Priority.allCases[i % 5]),
        createdAt: referenceNow.addingTimeInterval(-Double(ticketCount - i) * 60),
        isReady: depsByIndex[i].isEmpty, dependsOn: depsByIndex[i]
      )
    }
    let board = Board(project: "stress", asOf: referenceNow, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: referenceNow.addingTimeInterval(-60), tickets: tickets, isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil
    )
    return (board, queue)
  }

  /// Why: five columns, direct-only holds-up counts, circle membership, and VoiceOver descriptions
  /// must stay consistent with one evaluator and never hide blockers behind a circle.
  @Test func fiveColumnsDirectCountsAndVoiceOverDescription() throws {
    let now = Self.referenceNow
    let records = [
      ItemRecord(id: "item-1", ticket: "TK-1", title: "Stuck item", startedAt: now.addingTimeInterval(-900),
                 facts: ItemFacts(state: .known(.parkedRuntime), lastChange: now.addingTimeInterval(-600))),
      ItemRecord(id: "item-2", ticket: "TK-2", title: "Running item", startedAt: now.addingTimeInterval(-300),
                 facts: ItemFacts(state: .known(.running), lastChange: now.addingTimeInterval(-60), stage: "implement",
                                  tasks: [.init(state: "running", phase: .known(.inTurn))])),
      ItemRecord(id: "item-3", ticket: "TK-3", title: "Prior failed attempt", startedAt: now.addingTimeInterval(-1_800),
                 facts: ItemFacts(state: .known(.failed), lastChange: now.addingTimeInterval(-1_200))),
    ]
    let board = Board(project: "harbor", asOf: now, records: records, hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(
        at: now.addingTimeInterval(-60),
        tickets: [
          Self.makeTicket("TK-3", priority: .urgent),
          Self.makeTicket("TK-4", priority: .high, deps: [("TK-3", .open)]),
          Self.makeTicket("TK-5", priority: .medium, deps: [("TK-4", .open)]),
          Self.makeTicket("TK-6", priority: .low, deps: [("TK-7", .open), ("TK-99", .unknown)]),
          Self.makeTicket("TK-7", priority: .low, deps: [("TK-6", .open)]),
        ],
        isComplete: true
      ),
      failure: nil, isAsking: false, canRefreshFrom: nil
    )

    let projection = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(queue, readAt: now), source: "linear", now: now)
    #expect(projection.columns[BoardColumn.needsYou.rawValue].map(\.id) == ["TK-1"])
    #expect(projection.columns[BoardColumn.inProgress.rawValue].map(\.id) == ["TK-2"])
    #expect(projection.columns[BoardColumn.ready.rawValue].map(\.id) == ["TK-3"])
    #expect(projection.columns[BoardColumn.waiting.rawValue].map(\.id) == ["TK-4"])
    #expect(projection.columns[BoardColumn.later.rawValue].map(\.id) == ["TK-5", "TK-6", "TK-7"])
    #expect(projection.endedWork.map(\.ticket) == ["TK-3"])
    #expect(projection.cardsByID["TK-3"]?.holdsUp == ["TK-4"])
    #expect(projection.cardsByID["TK-4"]?.holdsUp == ["TK-5"])

    let spoken = try #require(projection.cardsByID["TK-6"]).accessibilityDescription
    #expect(spoken.contains("Priority: low") && spoken.contains("TK-6, TK-7") && spoken.contains("TK-99") && spoken.contains("Its state is unknown"))
  }

  /// Why: newly arriving tickets must take free rows without moving existing cards under the owner's pointer.
  @Test func newTicketsKeepExistingCellsFixed() {
    let before = BoardLayout.place(columns: [["T-1"], ["T-2"], ["T-3", "T-4"], ["T-5"], ["T-6"]])
    let after = BoardLayout.place(
      columns: [["T-0", "T-1"], ["T-2"], ["T-3", "T-3B", "T-4"], ["T-5", "T-5B"], ["T-6", "T-6B"]], kept: before
    )
    for (id, cell) in before { #expect(after[id] == cell, "Card \(id) moved") }
    #expect(Set(after.values).count == after.count)
  }

  /// Why: dependency lines crossing cards hide titles; every routed segment must stay inside gutters and gaps.
  @Test func routedLinesNeverCrossAnyCard() {
    let (board, queue) = Self.stressInputs(ticketCount: 120, dependencyCount: 360)
    let projection = BoardProjection.make(
      board: .fresh(board, readAt: Self.referenceNow), queue: .fresh(queue, readAt: Self.referenceNow),
      source: "linear", now: Self.referenceNow
    )
    let geometry = BoardGeometry.forWidth(1280)
    let scene = BoardLayout.buildScene(for: projection, geometry: geometry)
    let extraEdges = [
      BoardEdge(from: "S-0", to: "S-119", isTrouble: false),
      BoardEdge(from: "S-119", to: "S-0", isTrouble: true),
      BoardEdge(from: "S-119", to: "S-119", isTrouble: true),
    ]
    let allRoutes = BoardLayout.route(edges: projection.edges + extraEdges, cells: scene.cells, in: geometry)
    #expect(allRoutes.count == projection.edges.count + extraEdges.count)

    let insetCards = scene.cells.mapValues { geometry.rect(for: $0).insetBy(dx: 1, dy: 1) }
    for route in allRoutes {
      for (a, b) in zip(route.points, route.points.dropFirst()) {
        let segment = CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(a.x - b.x), height: abs(a.y - b.y)).insetBy(dx: -0.1, dy: -0.1)
        let crossed = insetCards.first { $0.value.intersects(segment) }
        #expect(crossed == nil, "Route \(route.edge.from.rawValue)->\(route.edge.to.rawValue) crossed \(crossed?.key.rawValue ?? "")")
      }
    }
  }

  /// Why: keyboard walking must follow the displayed order and return via trail on left-then-right.
  @Test func keyboardWalkingFollowsDisplayedOrderAndTrail() throws {
    let now = Self.referenceNow
    let board = Board(project: "walk", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: now, tickets: [
        Self.makeTicket("A-1", priority: .urgent),
        Self.makeTicket("A-2", priority: .high, deps: [("A-1", .open)]),
        Self.makeTicket("A-3", priority: .medium, deps: [("A-2", .open)]),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil
    )
    let projection = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(queue, readAt: now), source: "linear", now: now)
    let scene = BoardLayout.buildScene(for: projection, geometry: BoardGeometry.forWidth(1280))

    let first = try #require(BoardWalker.step(.down, from: nil, in: scene, trail: []))
    #expect(first.target == scene.displayedOrder[0])
    #expect(BoardWalker.step(.up, from: first.target, in: scene, trail: []) == nil)
    #expect(BoardWalker.step(.down, from: first.target, in: scene, trail: [])?.target == scene.displayedOrder[1])

    let back = try #require(BoardWalker.step(.back, from: "A-3", in: scene, trail: []))
    #expect(back.target == "A-2" && back.trail == ["A-3"])
    let returned = try #require(BoardWalker.step(.ahead, from: back.target, in: scene, trail: back.trail))
    #expect(returned.target == "A-3" && returned.trail.isEmpty)
    #expect(BoardWalker.step(.ahead, from: "A-1", in: scene, trail: [])?.target == "A-2")
  }

  /// Why: 500 tickets with 1,500 dependencies must compute the full projection and scene in under 50 ms.
  @Test func stress500Tickets1500DependenciesMeetsBudget() {
    let (board, queue) = Self.stressInputs(ticketCount: 500, dependencyCount: 1_500)
    #expect(queue.answer?.tickets.count == 500)
    #expect(queue.answer?.tickets.reduce(0) { $0 + $1.dependsOn.count } == 1_500)

    let geometry = BoardGeometry.forWidth(1440)
    let start = ContinuousClock.now
    let projection = BoardProjection.make(
      board: .fresh(board, readAt: Self.referenceNow), queue: .fresh(queue, readAt: Self.referenceNow),
      source: "linear", now: Self.referenceNow
    )
    let scene = BoardLayout.buildScene(for: projection, geometry: geometry)
    let elapsed = ContinuousClock.now - start
    let ms = Double(elapsed.components.seconds) * 1_000.0 + Double(elapsed.components.attoseconds) / 1e15

    #expect(scene.cells.count == 500 && scene.routes.count == 1_500)
    #expect(ms > 0.0, "Clock measurement must be strictly positive")
    #expect(ms < 50.0, "Scene build took \(ms) ms, expected < 50 ms")
  }
}
