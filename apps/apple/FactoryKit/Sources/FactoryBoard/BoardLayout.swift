import CoreGraphics
import Foundation

/// Pure grid placement, orthogonal lane routing, and keyboard navigation for the five-column board.
/// Same input always yields the exact same coordinates and routes.
public enum BoardLayout {
    public struct Cell: Hashable, Sendable {
        public let column: Int
        public let row: Int

        public init(column: Int, row: Int) {
            self.column = column
            self.row = row
        }
    }

    public struct Edge: Hashable, Sendable {
        /// The prerequisite ticket that must finish first.
        public let from: String
        /// The ticket waiting on `from`.
        public let to: String

        public init(from: String, to: String) {
            self.from = from
            self.to = to
        }
    }

    public struct Route: Sendable, Identifiable, Hashable {
        public let edge: Edge
        public let points: [CGPoint]
        /// Precomputed bounding box (including arrowhead padding) for fast viewport culling.
        public let bounds: CGRect

        public var id: Edge { edge }

        public init(edge: Edge, points: [CGPoint]) {
            self.edge = edge
            self.points = points
            var minX = CGFloat.infinity
            var minY = CGFloat.infinity
            var maxX = -CGFloat.infinity
            var maxY = -CGFloat.infinity
            for p in points {
                if p.x < minX { minX = p.x }
                if p.y < minY { minY = p.y }
                if p.x > maxX { maxX = p.x }
                if p.y > maxY { maxY = p.y }
            }
            if minX.isFinite {
                self.bounds = CGRect(
                    x: minX - 10,
                    y: minY - 10,
                    width: (maxX - minX) + 20,
                    height: (maxY - minY) + 20
                )
            } else {
                self.bounds = .zero
            }
        }
    }

    public struct Geometry: Sendable, Hashable {
        public let columnWidth: CGFloat
        public let cardHeight: CGFloat
        public let gapY: CGFloat
        /// Width of the gutter left of each column. The last entry lies right of the last column.
        public let gutters: [CGFloat]
        /// Precomputed left edge X of each column (0...gutters.count-1).
        private let columnOffsets: [CGFloat]

        public init(columnWidth: CGFloat, cardHeight: CGFloat, gapY: CGFloat, gutters: [CGFloat]) {
            self.columnWidth = columnWidth
            self.cardHeight = cardHeight
            self.gapY = gapY
            self.gutters = gutters
            var offsets: [CGFloat] = []
            offsets.reserveCapacity(max(1, gutters.count))
            var x: CGFloat = 0
            for i in 0..<max(1, gutters.count) {
                if i > 0 {
                    x += columnWidth + (i < gutters.count ? gutters[i] : 0)
                }
                offsets.append(x)
            }
            self.columnOffsets = offsets
        }

        public var pitch: CGFloat { cardHeight + gapY }

        public func x(_ column: Int) -> CGFloat {
            guard column > 0 else { return 0 }
            if column < columnOffsets.count {
                return columnOffsets[column]
            }
            var result = columnOffsets.last ?? 0
            for i in columnOffsets.count...column {
                let gutter = i < gutters.count ? gutters[i] : (gutters.last ?? 24)
                result += columnWidth + gutter
            }
            return result
        }

        public func origin(_ cell: Cell) -> CGPoint {
            CGPoint(x: x(cell.column), y: CGFloat(cell.row) * pitch)
        }

        public func totalWidth(columns: Int = 5) -> CGFloat {
            let lastCol = max(0, columns - 1)
            let trailing = columns < gutters.count ? gutters[columns] : (gutters.last ?? 0)
            return x(lastCol) + columnWidth + trailing
        }
    }

    /// Precomputed board layout scene ready for virtualized rendering and culling.
    public struct Scene: Sendable {
        public let cells: [String: Cell]
        public let cardsByRow: [[String]]
        public let routes: [Route]
        public let stubIDs: [String]
        public let maxRow: Int
        public let contentSize: CGSize
        public let geometry: Geometry

        public init(
            columns: [[String]],
            edges: [Edge],
            unresolvedOrExternalIDs: [String],
            kept: [String: Cell] = [:],
            geometry: Geometry,
            alignFrom: Int = 3
        ) {
            let placed = BoardLayout.place(columns, edges: edges, kept: kept, alignFrom: alignFrom)
            let routed = BoardLayout.route(edges, cells: placed, in: geometry)
            let maxRow = placed.values.map(\.row).max() ?? 0
            var byRow = Array(repeating: [String](), count: maxRow + 1)
            for col in columns {
                for id in col {
                    if let cell = placed[id] {
                        byRow[cell.row].append(id)
                    }
                }
            }
            self.cells = placed
            self.cardsByRow = byRow
            self.routes = routed
            self.stubIDs = unresolvedOrExternalIDs.filter { placed[$0] != nil }
            self.maxRow = maxRow
            self.geometry = geometry
            self.contentSize = CGSize(
                width: geometry.totalWidth(columns: max(columns.count, 5)),
                height: CGFloat(maxRow + 1) * geometry.pitch
            )
        }
    }

    /// Places cards into column cells in O(V + E) time.
    /// Existing cards in `kept` keep their exact cell so arriving tickets move nothing on screen.
    /// Columns before `alignFrom` keep their given priority/age order; later columns align beside
    /// what they wait for, leaving at most one empty cell gap.
    public static func place(
        _ columns: [[String]],
        edges: [Edge],
        kept: [String: Cell] = [:],
        alignFrom: Int = 3
    ) -> [String: Cell] {
        let totalCards = columns.reduce(0) { $0 + $1.count }
        var cells: [String: Cell] = Dictionary(minimumCapacity: totalCards)

        // Pre-index incoming edges in O(E) so per-card lookups are O(deg).
        var incoming: [String: [String]] = Dictionary(minimumCapacity: totalCards)
        for edge in edges {
            incoming[edge.to, default: []].append(edge.from)
        }

        for (column, ids) in columns.enumerated() {
            var taken = Set<Int>(minimumCapacity: ids.count)
            for id in ids {
                if let old = kept[id], old.column == column {
                    cells[id] = old
                    taken.insert(old.row)
                }
            }

            let fresh = ids.filter { cells[$0] == nil }
            if fresh.isEmpty { continue }

            let aligned = column >= alignFrom
            var order: [(id: String, at: Int)] = []
            order.reserveCapacity(fresh.count)

            if !aligned {
                for id in fresh {
                    order.append((id, 0))
                }
            } else {
                let colSet = Set(ids)
                // Build intra-column dependency graph for fresh cards in O(deg).
                var intraPredecessors: [String: [String]] = [:]
                var intraDependents: [String: [String]] = [:]
                var freshSet = Set(fresh)

                for id in fresh {
                    guard let preds = incoming[id] else { continue }
                    for pred in preds where colSet.contains(pred) && pred != id {
                        intraPredecessors[id, default: []].append(pred)
                        intraDependents[pred, default: []].append(id)
                    }
                }

                // Desired row from the closest preceding column.
                func wish(_ id: String) -> Int? {
                    guard let preds = incoming[id] else { return nil }
                    var closestCol = -1
                    var sum = 0
                    var cnt = 0
                    for pred in preds {
                        guard let cell = cells[pred], cell.column < column else { continue }
                        if cell.column > closestCol {
                            closestCol = cell.column
                            sum = cell.row
                            cnt = 1
                        } else if cell.column == closestCol {
                            sum += cell.row
                            cnt += 1
                        }
                    }
                    return cnt > 0 ? sum / cnt : nil
                }

                // Cards without intra-column prerequisites go first, aligned beside their nearest blocker.
                var roots: [(id: String, at: Int, seq: Int)] = []
                var dependentIds: [String] = []
                for (seq, id) in fresh.enumerated() {
                    if intraPredecessors[id] == nil {
                        roots.append((id, wish(id) ?? seq, seq))
                    } else {
                        dependentIds.append(id)
                    }
                }
                roots.sort { ($0.at, $0.seq) < ($1.at, $1.seq) }
                for item in roots {
                    order.append((item.id, item.at))
                }

                // Place intra-column dependents below their prerequisites using O(V + E) topological order.
                // Cycles break deterministically in input order.
                if !dependentIds.isEmpty {
                    var placedSet = Set<String>(minimumCapacity: ids.count)
                    for id in ids where cells[id] != nil { placedSet.insert(id) }
                    for item in roots { placedSet.insert(item.id) }

                    var remainingInDegree: [String: Int] = Dictionary(minimumCapacity: dependentIds.count)
                    var seqOf: [String: Int] = Dictionary(minimumCapacity: dependentIds.count)
                    for (idx, id) in dependentIds.enumerated() {
                        seqOf[id] = idx
                        let unmet = (intraPredecessors[id] ?? []).count { !placedSet.contains($0) && freshSet.contains($0) }
                        remainingInDegree[id] = unmet
                    }

                    // Ready queue kept in input-sequence order via simple min-scan or ready set.
                    var readyList = dependentIds.filter { (remainingInDegree[$0] ?? 0) == 0 }
                    var readyHead = 0
                    var fallbackCursor = 0
                    var remaining = dependentIds.count
                    freshSet.removeAll(keepingCapacity: false)

                    while remaining > 0 {
                        let chosen: String
                        if readyHead < readyList.count {
                            chosen = readyList[readyHead]
                            readyHead += 1
                        } else {
                            // Break cycle: pick first unplaced dependent in original order.
                            while fallbackCursor < dependentIds.count && placedSet.contains(dependentIds[fallbackCursor]) {
                                fallbackCursor += 1
                            }
                            chosen = dependentIds[fallbackCursor]
                            fallbackCursor += 1
                        }
                        guard placedSet.insert(chosen).inserted else { continue }
                        remaining -= 1
                        order.append((chosen, 0))

                        for next in intraDependents[chosen] ?? [] {
                            guard !placedSet.contains(next), let deg = remainingInDegree[next] else { continue }
                            let nextDeg = deg - 1
                            remainingInDegree[next] = nextDeg
                            if nextDeg == 0 {
                                readyList.append(next)
                            }
                        }
                    }
                }
            }

            var next = 0
            for (id, at) in order {
                // At most one cell in a row stays empty.
                var row = max(next, min(at, next + 1))
                while taken.contains(row) { row += 1 }
                taken.insert(row)
                cells[id] = Cell(column: column, row: row)
                next = aligned ? row + 1 : 0
            }
        }

        return cells
    }

    // MARK: - Line Routing

    private struct Span {
        let key: String
        var low: CGFloat
        var high: CGFloat
        let down: Bool
    }

    /// Packs overlapping spans into distinct lanes. Everything from one source shares its lane.
    /// Lines going down are nested from the right and lines going up from the left to avoid crossings.
    private struct LaneTable {
        private var spans: [Int: [String: Span]] = [:]
        private var lanes: [Int: (lane: [String: Int], count: Int)] = [:]

        mutating func widen(_ index: Int, _ key: String, from a: CGFloat, to b: CGFloat) {
            if var existing = spans[index]?[key] {
                existing.low = min(existing.low, a, b)
                existing.high = max(existing.high, a, b)
                spans[index]?[key] = existing
            } else {
                spans[index, default: [:]][key] = Span(
                    key: key,
                    low: min(a, b),
                    high: max(a, b),
                    down: b > a
                )
            }
        }

        mutating func pack() {
            for (index, group) in spans {
                let all = Array(group.values)
                let up = packGroup(all.filter { !$0.down })
                let down = packGroup(all.filter(\.down))
                let count = up.count + down.count
                var merged = up.lane
                merged.reserveCapacity(all.count)
                for (key, laneIndex) in down.lane {
                    merged[key] = count - 1 - laneIndex
                }
                lanes[index] = (merged, max(1, count))
            }
        }

        private func packGroup(_ group: [Span]) -> (lane: [String: Int], count: Int) {
            let sorted = group.sorted { ($0.low, $0.high, $0.key) < ($1.low, $1.high, $1.key) }
            var ends: [CGFloat] = []
            var lane: [String: Int] = Dictionary(minimumCapacity: sorted.count)
            for span in sorted {
                if let free = ends.firstIndex(where: { $0 < span.low }) {
                    ends[free] = span.high
                    lane[span.key] = free
                } else {
                    lane[span.key] = ends.count
                    ends.append(span.high)
                }
            }
            return (lane, ends.count)
        }

        func offset(_ index: Int, _ key: String, room: CGFloat, step: CGFloat) -> CGFloat {
            guard let group = lanes[index] else { return 0 }
            let count = CGFloat(group.count)
            let gap = min(step, room / max(1, count - 1))
            let idx = CGFloat(group.lane[key] ?? 0)
            return (idx - (count - 1) / 2) * gap
        }
    }

    /// Routes dependency edges orthogonally in gutters between columns and gaps between rows.
    /// Lines never cross any card. They exit below midpoint and enter above midpoint.
    public static func route(
        _ edges: [Edge],
        cells: [String: Cell],
        in geometry: Geometry
    ) -> [Route] {
        let port = min(8, geometry.cardHeight / 8)
        func outY(_ cell: Cell) -> CGFloat { CGFloat(cell.row) * geometry.pitch + geometry.cardHeight / 2 + port }
        func inY(_ cell: Cell) -> CGFloat { CGFloat(cell.row) * geometry.pitch + geometry.cardHeight / 2 - port }
        func gapRow(_ from: Cell, _ to: Cell) -> Int? {
            if to.column == from.column || to.column == from.column + 1 { return nil }
            return to.row > from.row ? from.row + 1 : from.row
        }

        var plans: [(edge: Edge, from: Cell, to: Cell, gap: Int?)] = []
        plans.reserveCapacity(edges.count)
        for edge in edges {
            guard let from = cells[edge.from], let to = cells[edge.to] else { continue }
            plans.append((edge, from, to, gapRow(from, to)))
        }

        var vertical = LaneTable()
        var horizontal = LaneTable()

        for plan in plans {
            let key = plan.edge.from
            if let gap = plan.gap {
                let y = CGFloat(gap) * geometry.pitch - geometry.gapY / 2
                vertical.widen(plan.from.column + 1, key, from: outY(plan.from), to: y)
                vertical.widen(plan.to.column, key, from: y, to: inY(plan.to))
                horizontal.widen(
                    gap,
                    key,
                    from: CGFloat(plan.from.column + 1),
                    to: CGFloat(plan.to.column)
                )
            } else {
                vertical.widen(plan.from.column + 1, key, from: outY(plan.from), to: inY(plan.to))
            }
        }

        vertical.pack()
        horizontal.pack()

        func laneX(_ index: Int, _ key: String) -> CGFloat {
            let gutter = index < geometry.gutters.count ? geometry.gutters[index] : (geometry.gutters.last ?? 24)
            let room = max(0, gutter - 22)
            let raw = geometry.x(index) - gutter / 2 - 2 + vertical.offset(index, key, room: room, step: 7)
            return (raw * 2).rounded() / 2
        }

        return plans.map { plan in
            let key = plan.edge.from
            let x1 = geometry.x(plan.from.column) + geometry.columnWidth
            let y1 = outY(plan.from)
            let y2 = inY(plan.to)
            let first = laneX(plan.from.column + 1, key)
            let sameCol = plan.to.column == plan.from.column
            let tipX = sameCol ? x1 + 2 : geometry.x(plan.to.column) - 2

            var points: [CGPoint] = []
            points.reserveCapacity(plan.gap == nil ? 4 : 6)
            points.append(CGPoint(x: x1, y: y1))
            points.append(CGPoint(x: first, y: y1))

            if let gap = plan.gap {
                let y = CGFloat(gap) * geometry.pitch - geometry.gapY / 2
                    + horizontal.offset(gap, key, room: max(0, geometry.gapY - 8), step: 4)
                let last = laneX(plan.to.column, key)
                points.append(CGPoint(x: first, y: y))
                points.append(CGPoint(x: last, y: y))
                points.append(CGPoint(x: last, y: y2))
            } else {
                points.append(CGPoint(x: first, y: y2))
            }
            points.append(CGPoint(x: tipX, y: y2))

            return Route(edge: plan.edge, points: points)
        }
    }
}

/// Walking the board by keyboard: up and down through reading order, left to what a card waits for,
/// right to what it holds up. Left then right returns via `trail`.
public enum BoardWalk {
    public enum Direction: Sendable, Hashable {
        case up
        case down
        case back
        case ahead
    }

    public static func step(
        _ direction: Direction,
        from id: String?,
        order: [String],
        links: (String) -> BoardLinks?,
        trail: [String]
    ) -> (to: String, trail: [String])? {
        guard let id, let index = order.firstIndex(of: id) else {
            return order.first.map { ($0, []) }
        }
        switch direction {
        case .up:
            return index > 0 ? (order[index - 1], []) : nil
        case .down:
            return index + 1 < order.count ? (order[index + 1], []) : nil
        case .back, .ahead:
            guard let cardLinks = links(id) else { return nil }
            let orderSet = Set(order)
            let ways = (direction == .back ? cardLinks.waitsFor : cardLinks.blocks).filter { orderSet.contains($0) }
            if let last = trail.last, ways.contains(last) {
                return (last, Array(trail.dropLast()))
            }
            return ways.first.map { ($0, trail + [id]) }
        }
    }
}
