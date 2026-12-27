import CoreGraphics
import FactoryModel
import Foundation
import Observation
import SwiftUI

public struct BoardCell: Hashable, Sendable {
  public let column, row: Int
  public init(column: Int, row: Int) { self.column = column; self.row = row }
}

public struct BoardGeometry: Equatable, Sendable {
  public let columnWidth, cardHeight, rowGap, gutterWidth, rightGutter: CGFloat
  public static let columnCount = BoardColumn.allCases.count
  public static let minimumPictureWidth: CGFloat = 1040

  /// Whether the list serves better than the picture: in a narrow window, at the largest text and with VoiceOver.
  public static func shouldUseList(
    voiceOverEnabled: Bool, dynamicTypeSize: DynamicTypeSize, availableWidth: CGFloat
  ) -> Bool {
    voiceOverEnabled || dynamicTypeSize.isAccessibilitySize || (availableWidth > 0 && availableWidth < minimumPictureWidth)
  }

  public init(columnWidth: CGFloat = 200, cardHeight: CGFloat = 116, rowGap: CGFloat = 16, gutterWidth: CGFloat = 28, rightGutter: CGFloat = 28) {
    self.columnWidth = columnWidth; self.cardHeight = cardHeight; self.rowGap = rowGap; self.gutterWidth = gutterWidth; self.rightGutter = rightGutter
  }

  public static func forWidth(_ availableWidth: CGFloat, scale: CGFloat = 1.0) -> BoardGeometry {
    let clamped = min(max(1.0, scale), 1.35)
    return BoardGeometry(
      columnWidth: max(180, ((availableWidth - CGFloat(columnCount) * 28) / CGFloat(columnCount)).rounded(.down)),
      cardHeight: (116 * clamped).rounded(.up), rowGap: (16 * clamped).rounded(.up)
    )
  }

  public func rect(for cell: BoardCell) -> CGRect {
    CGRect(x: CGFloat(cell.column) * (columnWidth + gutterWidth), y: CGFloat(cell.row) * (cardHeight + rowGap),
           width: columnWidth, height: cardHeight)
  }
  public func gutterX(afterColumn column: Int, lane: Int, laneCount: Int = 5) -> CGFloat {
    let start = CGFloat(column) * (columnWidth + gutterWidth) + columnWidth
    let usable = max(2, (column == Self.columnCount - 1 ? rightGutter : gutterWidth) - 6)
    return start + 3 + usable * (CGFloat(lane) / CGFloat(max(5, laneCount) - 1))
  }
  public func gapY(belowRow row: Int, lane: Int = 0, laneCount: Int = 1) -> CGFloat {
    let top = CGFloat(row) * (cardHeight + rowGap) + cardHeight
    return laneCount <= 1 ? top + rowGap * 0.5 : top + 2.5 + max(2, rowGap - 5) * (CGFloat(lane) / CGFloat(laneCount - 1))
  }
  public func contentSize(rowCount: Int) -> CGSize {
    let width = CGFloat(Self.columnCount) * columnWidth + CGFloat(Self.columnCount - 1) * gutterWidth + rightGutter
    let height = rowCount == 0 ? 0 : CGFloat(rowCount) * cardHeight + CGFloat(rowCount - 1) * rowGap + rowGap
    return CGSize(width: width, height: height)
  }
}

public struct BoardRoute: Hashable, Sendable {
  public let edge: BoardEdge, points: [CGPoint], pointsLeftAtEnd: Bool
}

public struct BoardScene: Equatable, Sendable {
  public let projection: BoardProjection, geometry: BoardGeometry
  public let cells: [TicketKey: BoardCell], rows: [[TicketKey?]], routes: [BoardRoute]
  public let contentSize: CGSize, displayedOrder: [TicketKey]
  public let visibleBlockers, visibleDependents: [TicketKey: [TicketKey]]
  public var rowCount: Int { rows.count }
}

public enum BoardLayout {
  public static func place(columns: [[TicketKey]]) -> [TicketKey: BoardCell] {
    Dictionary(uniqueKeysWithValues: columns.enumerated().flatMap { c, keys in
      keys.enumerated().map { r, key in (key, BoardCell(column: c, row: r)) }
    })
  }

  private static func assignLanes(_ spans: [(start: CGFloat, end: CGFloat)]) -> (lanes: [Int], count: Int) {
    guard !spans.isEmpty else { return ([], 1) }
    let order = spans.indices.sorted { spans[$0].start == spans[$1].start ? spans[$0].end < spans[$1].end : spans[$0].start < spans[$1].start }
    var (assigned, laneEnds) = (Array(repeating: 0, count: spans.count), [CGFloat]())
    for idx in order {
      if let lane = laneEnds.firstIndex(where: { $0 < spans[idx].start - 0.05 }) { assigned[idx] = lane; laneEnds[lane] = spans[idx].end }
      else { assigned[idx] = laneEnds.count; laneEnds.append(spans[idx].end) }
    }
    return (assigned, max(1, laneEnds.count))
  }

  /// Interval-colored orthogonal routing inside gutters and row gaps so unrelated edges share no segment.
  public static func route(edges: [BoardEdge], cells: [TicketKey: BoardCell], in geometry: BoardGeometry) -> [BoardRoute] {
    enum Leg { case one(Int, Int), two(Int, Int, Int, Int, Int, Int) }
    var gutterSpans = Array(repeating: [(start: CGFloat, end: CGFloat)](), count: BoardGeometry.columnCount)
    var gapSpans: [Int: [(start: CGFloat, end: CGFloat)]] = [:]
    var plans: [(edge: BoardEdge, x1: CGFloat, outY: CGFloat, endX: CGFloat, inY: CGFloat, left: Bool, leg: Leg)] = []
    plans.reserveCapacity(edges.count)

    for edge in edges {
      guard let c1 = cells[edge.from], let c2 = cells[edge.to] else { continue }
      let (r1, r2) = (geometry.rect(for: c1), geometry.rect(for: c2))
      let outY = r1.midY - 6
      if c2.column == c1.column || c2.column == c1.column + 1 {
        let left = c2.column == c1.column
        let (inY, i1) = (left ? r2.midY + 14 : r2.midY + 6, gutterSpans[c1.column].count)
        gutterSpans[c1.column].append((min(outY, inY), max(outY, inY)))
        plans.append((edge, r1.maxX, outY, left ? r2.maxX : r2.minX, inY, left, .one(c1.column, i1)))
      } else {
        let forward = c2.column > c1.column
        let (g1, g2) = (c1.column, forward ? c2.column - 1 : c2.column)
        let (inY, gapBottom) = (forward ? r2.midY + 6 : r2.midY + 14, r1.maxY + geometry.rowGap)
        let i1 = gutterSpans[g1].count; gutterSpans[g1].append((outY, gapBottom))
        let i2 = gutterSpans[g2].count; gutterSpans[g2].append((min(inY, r1.maxY), max(inY, gapBottom)))
        let gi = gapSpans[c1.row, default: []].count
        gapSpans[c1.row, default: []].append((CGFloat(min(g1, g2)), CGFloat(max(g1, g2))))
        plans.append((edge, r1.maxX, outY, forward ? r2.minX : r2.maxX, inY, !forward, .two(g1, i1, g2, i2, c1.row, gi)))
      }
    }

    let (gutterLanes, gapLanes) = (gutterSpans.map(assignLanes), gapSpans.mapValues(assignLanes))
    return plans.map { p in
      switch p.leg {
      case .one(let g, let i):
        let gx = geometry.gutterX(afterColumn: g, lane: gutterLanes[g].lanes[i], laneCount: gutterLanes[g].count)
        return BoardRoute(edge: p.edge, points: [
          CGPoint(x: p.x1, y: p.outY), CGPoint(x: gx, y: p.outY), CGPoint(x: gx, y: p.inY), CGPoint(x: p.endX, y: p.inY)
        ], pointsLeftAtEnd: p.left)
      case .two(let g1, let i1, let g2, let i2, let row, let gi):
        let gx1 = geometry.gutterX(afterColumn: g1, lane: gutterLanes[g1].lanes[i1], laneCount: gutterLanes[g1].count)
        let gx2 = geometry.gutterX(afterColumn: g2, lane: gutterLanes[g2].lanes[i2], laneCount: gutterLanes[g2].count)
        let alloc = gapLanes[row] ?? ([0], 1)
        let gy = geometry.gapY(belowRow: row, lane: alloc.lanes[gi], laneCount: alloc.count)
        return BoardRoute(edge: p.edge, points: [
          CGPoint(x: p.x1, y: p.outY), CGPoint(x: gx1, y: p.outY), CGPoint(x: gx1, y: gy),
          CGPoint(x: gx2, y: gy), CGPoint(x: gx2, y: p.inY), CGPoint(x: p.endX, y: p.inY),
        ], pointsLeftAtEnd: p.left)
      }
    }
  }

  public static func buildScene(for projection: BoardProjection, geometry: BoardGeometry) -> BoardScene {
    let columnKeys = projection.columns.map { $0.map(\.id) }
    let cells = place(columns: columnKeys)
    let rowCount = columnKeys.map(\.count).max() ?? 0
    let rows = (0..<rowCount).map { r in (0..<BoardGeometry.columnCount).map { c in r < columnKeys[c].count ? columnKeys[c][r] : nil } }
    var (visibleBlockers, visibleDependents) = ([TicketKey: [TicketKey]](), [TicketKey: [TicketKey]]())
    for edge in projection.edges where cells[edge.from] != nil && cells[edge.to] != nil {
      visibleBlockers[edge.to, default: []].append(edge.from)
      visibleDependents[edge.from, default: []].append(edge.to)
    }
    return BoardScene(
      projection: projection, geometry: geometry, cells: cells, rows: rows,
      routes: route(edges: projection.edges, cells: cells, in: geometry),
      contentSize: geometry.contentSize(rowCount: rowCount), displayedOrder: columnKeys.flatMap { $0 },
      visibleBlockers: visibleBlockers, visibleDependents: visibleDependents
    )
  }
}

public enum BoardWalkDirection: Sendable { case up, down, back, ahead }

public struct BoardWalkStep: Equatable, Sendable {
  public let target: TicketKey, trail: [TicketKey]
}

public enum BoardWalker {
  public static func step(
    _ direction: BoardWalkDirection, from current: TicketKey?, in scene: BoardScene, trail: [TicketKey]
  ) -> BoardWalkStep? {
    let order = scene.displayedOrder
    guard !order.isEmpty else { return nil }
    guard let current else { return direction == .up ? nil : BoardWalkStep(target: order[0], trail: []) }
    switch direction {
    case .down:
      guard let idx = order.firstIndex(of: current), idx + 1 < order.count else { return nil }
      return BoardWalkStep(target: order[idx + 1], trail: [])
    case .up:
      guard let idx = order.firstIndex(of: current), idx > 0 else { return nil }
      return BoardWalkStep(target: order[idx - 1], trail: [])
    case .back:
      guard let blocker = scene.visibleBlockers[current]?.first else { return nil }
      return BoardWalkStep(target: blocker, trail: trail.filter { $0 != current && $0 != blocker } + [current])
    case .ahead:
      if let backTo = trail.last, scene.visibleDependents[current]?.contains(backTo) == true {
        return BoardWalkStep(target: backTo, trail: Array(trail.dropLast()))
      }
      return scene.visibleDependents[current]?.first.map { BoardWalkStep(target: $0, trail: []) }
    }
  }
}

/// Shared asynchronous off-main-actor projection and optional scene driver for Mac and iPhone views.
@MainActor @Observable
public final class BoardModel {
  public struct Key: Equatable, Sendable {
    let board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String?
    let boardFresh, queueFresh, isAnswerOld: Bool, failureAge: Int?, widthBucket: Int?, scaleBucket: Int
    var withoutLayout: Self {
      Self(board: board, queue: queue, source: source, boardFresh: boardFresh, queueFresh: queueFresh,
           isAnswerOld: isAnswerOld, failureAge: failureAge, widthBucket: nil, scaleBucket: 100)
    }
  }

  public private(set) var projection: BoardProjection = .loading
  public private(set) var scene: BoardScene?
  public private(set) var walkTrail: [TicketKey] = []
  public var selection: TicketKey? { didSet { if selection == nil { walkTrail = [] } } }
  public var selectedCard: BoardCard? { selection.flatMap { projection.cardsByID[$0] } }

  @ObservationIgnored private var lastKey: Key?
  @ObservationIgnored private var generation: UInt64 = 0
  public init() {}

  public nonisolated static func key(
    board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String? = nil,
    now: Date, pictureWidth: CGFloat? = nil, scale: CGFloat = 1.0
  ) -> Key {
    let isAnswerOld = queue.value?.answer.map { now.timeIntervalSince($0.at) > BoardProjection.answerMaxAge } ?? false
    let failureAge = queue.value?.failure.map { max(0, Int((now.timeIntervalSince($0.at) / 60).rounded(.down))) }
    return Key(
      board: board, queue: queue, source: source ?? queue.value?.source,
      boardFresh: board.isFresh(at: now), queueFresh: queue.isFresh(at: now),
      isAnswerOld: isAnswerOld, failureAge: failureAge,
      widthBucket: pictureWidth.map { Int(($0 / 8).rounded()) * 8 },
      scaleBucket: Int((min(max(1.0, scale), 1.35) * 100).rounded())
    )
  }

  @discardableResult
  public func clearOnAccessRefusal(board: ScreenState<Board>, queue: ScreenState<TicketQueue>) -> Bool {
    guard let refusal = BoardProjection.accessRefusal(board: board, queue: queue) else { return false }
    generation &+= 1; lastKey = nil; projection = .refused(refusal); scene = nil; selection = nil; walkTrail = []
    return true
  }

  public func update(
    board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String? = nil,
    now: Date = Date(), pictureWidth: CGFloat? = nil, scale: CGFloat = 1.0
  ) async {
    if clearOnAccessRefusal(board: board, queue: queue) { return }
    let nextKey = Self.key(board: board, queue: queue, source: source, now: now, pictureWidth: pictureWidth, scale: scale)
    if nextKey == lastKey { return }

    let cachedProj = nextKey.withoutLayout == lastKey?.withoutLayout ? projection : nil
    generation &+= 1
    let currentGen = generation
    let (builtProj, builtScene) = await Task.detached(priority: .userInitiated) {
      let proj = cachedProj ?? BoardProjection.make(board: board, queue: queue, source: source, now: now)
      let builtScene = pictureWidth.flatMap { width in
        proj.phase == .content && !proj.isEmpty
          ? BoardLayout.buildScene(for: proj, geometry: BoardGeometry.forWidth(width, scale: scale)) : nil
      }
      return (proj, builtScene)
    }.value

    guard !Task.isCancelled, currentGen == generation else { return }
    if lastKey != nil && (projection.edges != builtProj.edges || projection.columns.map { $0.map(\.id) } != builtProj.columns.map { $0.map(\.id) }) {
      walkTrail = []
    }
    lastKey = nextKey; projection = builtProj; scene = builtScene
    if let current = selection, builtProj.cardsByID[current] == nil { selection = nil; walkTrail = [] }
  }

  public func choose(_ key: TicketKey?) { selection = key; walkTrail = [] }
  public func walk(_ direction: BoardWalkDirection) -> TicketKey? {
    guard let scene, let next = BoardWalker.step(direction, from: selection, in: scene, trail: walkTrail) else { return nil }
    selection = next.target; walkTrail = next.trail; return next.target
  }
}
