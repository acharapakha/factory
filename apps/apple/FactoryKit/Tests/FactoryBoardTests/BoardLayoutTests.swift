import CoreGraphics
import FactoryBoard
import FactoryModel
import FactoryTheme
import Foundation
import SwiftUI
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
    #expect(board.ended.map(\.ticket) == ["TK-3"])
    #expect(projection.cardsByID["TK-3"]?.holdsUp == ["TK-4"])
    #expect(projection.cardsByID["TK-4"]?.holdsUp == ["TK-5"])

    let spoken = try #require(projection.cardsByID["TK-6"]).accessibilityDescription
    #expect(spoken.contains("Priority: low") && spoken.contains("TK-6, TK-7") && spoken.contains("TK-99") && spoken.contains("Its state is unknown"))
  }

  /// Why: each card must stand at its current index in tracker order without retained obsolete rows.
  @MainActor @Test func cardsStandAtCurrentIndicesWithoutRetainedRows() async throws {
    let now = Self.referenceNow
    let board = Board(project: "order", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let firstQueue = TicketQueue(
      answer: .init(at: now, tickets: [
        Self.makeTicket("T-1", priority: .high),
        Self.makeTicket("T-2", priority: .medium),
        Self.makeTicket("T-3", priority: .low),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    let model = BoardModel()
    await model.update(board: .fresh(board, readAt: now), queue: .fresh(firstQueue, readAt: now), now: now, pictureWidth: 1280)
    #expect(model.scene?.cells["T-3"] == BoardCell(column: BoardColumn.ready.rawValue, row: 2))

    // A newly urgent T-0 arrives ahead of T-3 while T-1 and T-2 finish: T-0 takes row 0, T-3 moves to row 1.
    let secondQueue = TicketQueue(
      answer: .init(at: now.addingTimeInterval(5), tickets: [
        Self.makeTicket("T-0", priority: .urgent),
        Self.makeTicket("T-3", priority: .low),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    await model.update(board: .fresh(board, readAt: now), queue: .fresh(secondQueue, readAt: now), now: now, pictureWidth: 1280)
    let scene = try #require(model.scene)
    #expect(scene.cells["T-0"] == BoardCell(column: BoardColumn.ready.rawValue, row: 0))
    #expect(scene.cells["T-3"] == BoardCell(column: BoardColumn.ready.rawValue, row: 1))
    #expect(scene.rowCount == 2)
  }

  /// Why: shared BoardModel must recompute when the clock passes 60s, reset trail on graph change, and wipe selection on sign-out.
  @MainActor @Test func boardModelClockFreshnessTrailResetAndRefusalWipe() async throws {
    let t0 = Self.referenceNow
    let board = Board(project: "demo", asOf: t0, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let linkedQueue = TicketQueue(
      answer: .init(at: t0, tickets: [
        Self.makeTicket("A-1", priority: .urgent),
        Self.makeTicket("A-2", priority: .high, deps: [("A-1", .open)]),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    let model = BoardModel()
    await model.update(board: .fresh(board, readAt: t0), queue: .fresh(linkedQueue, readAt: t0), now: t0, pictureWidth: 1280)
    #expect(model.projection.isCurrent)

    model.choose("A-2")
    #expect(model.walk(.back) == "A-1" && model.walkTrail == ["A-2"])

    // Advance clock past 60s with unchanged .fresh inputs: projection must become historical with stale notices.
    await model.update(board: .fresh(board, readAt: t0), queue: .fresh(linkedQueue, readAt: t0), now: t0.addingTimeInterval(61), pictureWidth: 1280)
    #expect(!model.projection.isCurrent)
    #expect(model.projection.notices.contains { $0.id == "board-stale" })

    // Refreshing the graph so A-2 no longer depends on A-1 must reset walkTrail.
    let unlinkedQueue = TicketQueue(
      answer: .init(at: t0.addingTimeInterval(65), tickets: [
        Self.makeTicket("A-1", priority: .urgent),
        Self.makeTicket("A-2", priority: .high),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    await model.update(
      board: .fresh(board, readAt: t0.addingTimeInterval(65)),
      queue: .fresh(unlinkedQueue, readAt: t0.addingTimeInterval(65)),
      now: t0.addingTimeInterval(65), pictureWidth: 1280
    )
    #expect(model.walkTrail.isEmpty)

    // Signing out on either source clears projection, scene, trail, and selection immediately.
    model.choose("A-1")
    await model.update(
      board: .failed(.signedOut),
      queue: .fresh(unlinkedQueue, readAt: t0.addingTimeInterval(65)),
      now: t0.addingTimeInterval(66), pictureWidth: 1280
    )
    #expect(model.selection == nil && model.scene == nil && model.projection.isEmpty)
  }

  /// Why: enlarged text up to .xxxLarge scales picture card height, accessibility sizes switch to list, and initial list selection reveals & focuses.
  @Test func largeTextCardScalingListCutoffAndInitialFocus() {
    let base = BoardGeometry.forWidth(1280, scale: DynamicTypeSize.large.factoryScaleFactor)
    let xxxLarge = BoardGeometry.forWidth(1280, scale: DynamicTypeSize.xxxLarge.factoryScaleFactor)
    #expect(xxxLarge.cardHeight > base.cardHeight && xxxLarge.rowGap > base.rowGap)
    #expect(!MacBoardView.shouldUseList(voiceOverEnabled: false, dynamicTypeSize: .xxxLarge, availableWidth: 1280))
    #expect(MacBoardView.shouldUseList(voiceOverEnabled: false, dynamicTypeSize: .accessibility1, availableWidth: 1280))
    #expect(MacBoardView.shouldUseList(voiceOverEnabled: true, dynamicTypeSize: .large, availableWidth: 1280))
    #expect(MacBoardView.shouldUseList(voiceOverEnabled: false, dynamicTypeSize: .large, availableWidth: 900))

    let now = Self.referenceNow
    let board = Board(project: "focus", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: now, tickets: [Self.makeTicket("TK-1")], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil, source: "linear"
    )
    let proj = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(queue, readAt: now), now: now)
    #expect(BoardListView.initialFocusTarget(selection: "TK-1", projection: proj) == "TK-1")
    #expect(BoardListView.initialFocusTarget(selection: "MISSING", projection: proj) == nil)
  }

  /// Why: dependency lines must stay inside gutters/gaps and never merge unrelated dependencies onto one segment.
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

    // Six crossing edges between columns 2 and 3 plus overlapping multi-column bridges from row 0.
    var denseCells: [TicketKey: BoardCell] = [:]
    var denseEdges: [BoardEdge] = []
    for r in 0..<6 {
      denseCells[TicketKey("L-\(r)")] = BoardCell(column: 2, row: r)
      denseCells[TicketKey("R-\(r)")] = BoardCell(column: 3, row: r)
      denseEdges.append(BoardEdge(from: TicketKey("L-\(r)"), to: TicketKey("R-\(5 - r)"), isTrouble: false))
    }
    denseCells["M-1"] = BoardCell(column: 1, row: 0)
    denseCells["M-4A"] = BoardCell(column: 4, row: 1)
    denseCells["M-4B"] = BoardCell(column: 4, row: 2)
    denseEdges.append(BoardEdge(from: "M-1", to: "M-4A", isTrouble: false))
    denseEdges.append(BoardEdge(from: "L-0", to: "M-4B", isTrouble: false))

    let denseRoutes = BoardLayout.route(edges: denseEdges, cells: denseCells, in: geometry)
    for group in [denseRoutes, allRoutes] {
      for i in 0..<group.count {
        for j in (i + 1)..<group.count {
          let (r1, r2) = (group[i], group[j])
          guard r1.edge.from != r2.edge.from && r1.edge.to != r2.edge.to else { continue }
          #expect(!Self.routesShareSegment(r1.points, r2.points),
                  "Unrelated routes \(r1.edge.from)->\(r1.edge.to) and \(r2.edge.from)->\(r2.edge.to) shared a segment")
        }
      }
    }
  }

  private static func routesShareSegment(_ p1: [CGPoint], _ p2: [CGPoint]) -> Bool {
    for (a1, b1) in zip(p1, p1.dropFirst()) {
      for (a2, b2) in zip(p2, p2.dropFirst()) {
        let h1 = abs(a1.y - b1.y) < 0.05, h2 = abs(a2.y - b2.y) < 0.05
        if h1 && h2 && abs(a1.y - a2.y) < 0.05 {
          if min(max(a1.x, b1.x), max(a2.x, b2.x)) - max(min(a1.x, b1.x), min(a2.x, b2.x)) > 0.05 { return true }
        }
        let v1 = abs(a1.x - b1.x) < 0.05, v2 = abs(a2.x - b2.x) < 0.05
        if v1 && v2 && abs(a1.x - a2.x) < 0.05 {
          if min(max(a1.y, b1.y), max(a2.y, b2.y)) - max(min(a1.y, b1.y), min(a2.y, b2.y)) > 0.05 { return true }
        }
      }
    }
    return false
  }

  /// Why: keyboard walking must follow displayed order, bound cycle trails without duplicates, and drop removed links.
  @Test func keyboardWalkingFollowsDisplayedOrderAndTrail() throws {
    let now = Self.referenceNow
    let board = Board(project: "walk", asOf: now, records: [], hasOlder: false, approvals: [], knowsAllApprovals: true)
    let queue = TicketQueue(
      answer: .init(at: now, tickets: [
        Self.makeTicket("A-1", priority: .urgent),
        Self.makeTicket("A-2", priority: .high, deps: [("A-1", .open)]),
        Self.makeTicket("A-3", priority: .medium, deps: [("A-2", .open)]),
        Self.makeTicket("C-1", priority: .low, deps: [("C-2", .open)]),
        Self.makeTicket("C-2", priority: .low, deps: [("C-3", .open)]),
        Self.makeTicket("C-3", priority: .low, deps: [("C-1", .open)]),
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

    // Cycle walking must never repeat keys or grow unboundedly.
    var current: TicketKey = "C-1"
    var trail: [TicketKey] = []
    for _ in 0..<10 {
      let step = try #require(BoardWalker.step(.back, from: current, in: scene, trail: trail))
      current = step.target
      trail = step.trail
      #expect(Set(trail).count == trail.count && trail.count <= 2)
    }

    // After A-2 no longer depends on A-1, an old trail entry must not jump from A-1 back to A-2.
    let unlinkedQueue = TicketQueue(
      answer: .init(at: now, tickets: [
        Self.makeTicket("A-1", priority: .urgent),
        Self.makeTicket("A-2", priority: .high),
      ], isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil
    )
    let unlinkedProj = BoardProjection.make(board: .fresh(board, readAt: now), queue: .fresh(unlinkedQueue, readAt: now), source: "linear", now: now)
    let unlinkedScene = BoardLayout.buildScene(for: unlinkedProj, geometry: BoardGeometry.forWidth(1280))
    #expect(BoardWalker.step(.ahead, from: "A-1", in: unlinkedScene, trail: ["A-2"]) == nil)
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
