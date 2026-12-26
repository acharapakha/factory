import CoreGraphics
import FactoryModel
import Foundation

public struct BoardCell: Hashable, Sendable {
  public let column: Int
  public let row: Int
  public init(column: Int, row: Int) {
    self.column = column
    self.row = row
  }
}

public struct BoardGeometry: Equatable, Sendable {
  public let columnWidth: CGFloat
  public let cardHeight: CGFloat
  public let rowGap: CGFloat
  public let gutterWidth: CGFloat
  public let rightGutter: CGFloat

  public static let columnCount = BoardColumn.allCases.count
  public static let minimumPictureWidth: CGFloat = 1040

  public init(
    columnWidth: CGFloat = 200, cardHeight: CGFloat = 116, rowGap: CGFloat = 16,
    gutterWidth: CGFloat = 28, rightGutter: CGFloat = 20
  ) {
    self.columnWidth = columnWidth
    self.cardHeight = cardHeight
    self.rowGap = rowGap
    self.gutterWidth = gutterWidth
    self.rightGutter = rightGutter
  }

  public static func forWidth(_ availableWidth: CGFloat) -> BoardGeometry {
    let gutters = CGFloat(columnCount - 1) * 28 + 20
    return BoardGeometry(columnWidth: max(180, ((availableWidth - gutters) / CGFloat(columnCount)).rounded(.down)))
  }

  public func rect(for cell: BoardCell) -> CGRect {
    CGRect(
      x: CGFloat(cell.column) * (columnWidth + gutterWidth),
      y: CGFloat(cell.row) * (cardHeight + rowGap),
      width: columnWidth, height: cardHeight
    )
  }

  public func gutterX(afterColumn column: Int, lane: Int, laneCount: Int = 5) -> CGFloat {
    let start = CGFloat(column) * (columnWidth + gutterWidth) + columnWidth
    let usable = max(2, (column == Self.columnCount - 1 ? rightGutter : gutterWidth) - 8)
    let fraction = laneCount <= 1 ? 0.5 : CGFloat(lane) / CGFloat(laneCount - 1)
    return start + 4 + usable * fraction
  }

  public func gapY(belowRow row: Int) -> CGFloat {
    CGFloat(row) * (cardHeight + rowGap) + cardHeight + rowGap * 0.5
  }

  public func contentSize(rowCount: Int) -> CGSize {
    let width = CGFloat(Self.columnCount) * columnWidth + CGFloat(Self.columnCount - 1) * gutterWidth + rightGutter
    let height = rowCount == 0 ? 0 : CGFloat(rowCount) * cardHeight + CGFloat(rowCount - 1) * rowGap + rowGap
    return CGSize(width: width, height: height)
  }
}

public struct BoardRoute: Hashable, Sendable {
  public let edge: BoardEdge
  public let points: [CGPoint]
  public let pointsLeftAtEnd: Bool
}

public struct BoardScene: Equatable, Sendable {
  public let projection: BoardProjection
  public let geometry: BoardGeometry
  public let cells: [TicketKey: BoardCell]
  public let rows: [[TicketKey?]]
  public let routes: [BoardRoute]
  public let contentSize: CGSize
  public let displayedOrder: [TicketKey]
  public let visibleBlockers: [TicketKey: [TicketKey]]
  public let visibleDependents: [TicketKey: [TicketKey]]
  public var rowCount: Int { rows.count }
}

public enum BoardLayout {
  /// Monotonic O(V) row placement preserving existing cells when tickets stay in their column.
  public static func place(columns: [[TicketKey]], kept: [TicketKey: BoardCell] = [:]) -> [TicketKey: BoardCell] {
    var cells: [TicketKey: BoardCell] = Dictionary(minimumCapacity: columns.reduce(0) { $0 + $1.count })
    for col in 0..<columns.count {
      var occupied = Set<Int>()
      for key in columns[col] {
        if let prev = kept[key], prev.column == col, prev.row >= 0, occupied.insert(prev.row).inserted {
          cells[key] = prev
        }
      }
      var nextRow = 0
      for key in columns[col] where cells[key] == nil {
        while occupied.contains(nextRow) { nextRow += 1 }
        cells[key] = BoardCell(column: col, row: nextRow)
        occupied.insert(nextRow)
        nextRow += 1
      }
    }
    return cells
  }

  /// Fixed-gutter O(E) orthogonal routing guaranteed to stay strictly inside gutters and row gaps.
  public static func route(edges: [BoardEdge], cells: [TicketKey: BoardCell], in geometry: BoardGeometry) -> [BoardRoute] {
    var routes: [BoardRoute] = []
    routes.reserveCapacity(edges.count)
    for (idx, edge) in edges.enumerated() {
      guard let c1 = cells[edge.from], let c2 = cells[edge.to] else { continue }
      let r1 = geometry.rect(for: c1)
      let r2 = geometry.rect(for: c2)
      let lane = idx % 5
      let gx1 = geometry.gutterX(afterColumn: c1.column, lane: lane)

      if c1 == c2 {
        let pts = [
          CGPoint(x: r1.maxX, y: r1.midY - 8), CGPoint(x: gx1, y: r1.midY - 8),
          CGPoint(x: gx1, y: r1.midY + 8), CGPoint(x: r1.maxX, y: r1.midY + 8),
        ]
        routes.append(BoardRoute(edge: edge, points: pts, pointsLeftAtEnd: true))
      } else if c2.column == c1.column + 1 || c2.column == c1.column {
        let pointsLeft = c2.column == c1.column
        let endX = pointsLeft ? r2.maxX : r2.minX
        let pts = [
          CGPoint(x: r1.maxX, y: r1.midY), CGPoint(x: gx1, y: r1.midY),
          CGPoint(x: gx1, y: r2.midY), CGPoint(x: endX, y: r2.midY),
        ]
        routes.append(BoardRoute(edge: edge, points: pts, pointsLeftAtEnd: pointsLeft))
      } else {
        let forward = c2.column > c1.column
        let gx2 = geometry.gutterX(afterColumn: forward ? c2.column - 1 : c2.column, lane: lane)
        let gy = geometry.gapY(belowRow: c1.row)
        let endX = forward ? r2.minX : r2.maxX
        let pts = [
          CGPoint(x: r1.maxX, y: r1.midY), CGPoint(x: gx1, y: r1.midY), CGPoint(x: gx1, y: gy),
          CGPoint(x: gx2, y: gy), CGPoint(x: gx2, y: r2.midY), CGPoint(x: endX, y: r2.midY),
        ]
        routes.append(BoardRoute(edge: edge, points: pts, pointsLeftAtEnd: !forward))
      }
    }
    return routes
  }

  public static func buildScene(
    for projection: BoardProjection, geometry: BoardGeometry, kept: [TicketKey: BoardCell] = [:]
  ) -> BoardScene {
    let cells = place(columns: projection.columns.map { $0.map(\.id) }, kept: kept)
    let rowCount = cells.values.map(\.row).max().map { $0 + 1 } ?? 0
    var rows = Array(repeating: Array<TicketKey?>(repeating: nil, count: BoardGeometry.columnCount), count: rowCount)
    for (key, cell) in cells where cell.column < BoardGeometry.columnCount && cell.row < rowCount {
      rows[cell.row][cell.column] = key
    }

    var displayedOrder: [TicketKey] = []
    displayedOrder.reserveCapacity(cells.count)
    for col in 0..<BoardGeometry.columnCount {
      for row in 0..<rowCount { if let key = rows[row][col] { displayedOrder.append(key) } }
    }

    var visibleBlockers: [TicketKey: [TicketKey]] = [:]
    var visibleDependents: [TicketKey: [TicketKey]] = [:]
    for edge in projection.edges where cells[edge.from] != nil && cells[edge.to] != nil {
      visibleBlockers[edge.to, default: []].append(edge.from)
      visibleDependents[edge.from, default: []].append(edge.to)
    }

    return BoardScene(
      projection: projection, geometry: geometry, cells: cells, rows: rows,
      routes: route(edges: projection.edges, cells: cells, in: geometry),
      contentSize: geometry.contentSize(rowCount: rowCount),
      displayedOrder: displayedOrder, visibleBlockers: visibleBlockers, visibleDependents: visibleDependents
    )
  }
}

public enum BoardWalkDirection: Sendable { case up, down, back, ahead }

public struct BoardWalkStep: Equatable, Sendable {
  public let target: TicketKey
  public let trail: [TicketKey]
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
      return BoardWalkStep(target: blocker, trail: trail + [current])
    case .ahead:
      if let backTo = trail.last, scene.cells[backTo] != nil {
        return BoardWalkStep(target: backTo, trail: Array(trail.dropLast()))
      }
      guard let dep = scene.visibleDependents[current]?.first else { return nil }
      return BoardWalkStep(target: dep, trail: [])
    }
  }
}
