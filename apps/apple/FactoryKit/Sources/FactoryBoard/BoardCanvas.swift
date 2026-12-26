import CoreGraphics
import SwiftUI

/// Standing of a card relative to the currently selected card on the board.
public enum BoardStanding: Sendable, Hashable {
    case plain
    case own
    case chain
    case rest
}

/// Highlighting state for the board graph (selected card and its connected chain).
public struct BoardFocusLook: Sendable {
    public let selected: String?
    public let upstream: Set<String>
    public let downstream: Set<String>
    public let chain: Set<String>

    public init(snapshot: BoardSnapshot, selected: String?) {
        if let selected, snapshot.cardsByID[selected] != nil {
            self.selected = selected
            let up = snapshot.upstream(of: selected)
            let down = snapshot.downstream(of: selected)
            self.upstream = up
            self.downstream = down
            self.chain = up.union(down)
        } else {
            self.selected = nil
            self.upstream = []
            self.downstream = []
            self.chain = []
        }
    }

    public func standing(_ id: String) -> BoardStanding {
        guard let selected else { return .plain }
        if id == selected { return .own }
        return chain.contains(id) ? .chain : .rest
    }

    public func inChain(_ edge: BoardLayout.Edge) -> Bool {
        guard let selected else { return false }
        let isUp: (String) -> Bool = { $0 == selected || upstream.contains($0) }
        let isDown: (String) -> Bool = { $0 == selected || downstream.contains($0) }
        return (isUp(edge.from) && isUp(edge.to)) || (isDown(edge.from) && isDown(edge.to))
    }
}

/// Pure path builder and line filter shared by the SwiftUI `Canvas` renderer and headless benchmarks.
public enum BoardLineRenderer {
    /// Above this count at rest, only lines originating from trouble cards are drawn.
    public static let calmLineLimit = 16

    /// Filters which routes should be drawn given the current selection and optional override.
    public static func visibleRoutes(
        from routes: [BoardLayout.Route],
        cardsByID: [String: BoardCard],
        look: BoardFocusLook,
        showAllLines: Bool = false
    ) -> [BoardLayout.Route] {
        guard !showAllLines, look.selected == nil, routes.count > calmLineLimit else {
            return routes
        }
        return routes.filter { cardsByID[$0.edge.from]?.state.isTrouble == true }
    }

    /// Appends one rounded orthogonal route and its arrowhead to a mutable `CGMutablePath`,
    /// clipping straight segments and corners strictly to `clipRect`.
    /// When `verticalCollector` is provided, clipped vertical spans are collected there for
    /// per-lane interval merging instead of drawing redundant overlapping strokes.
    private static func appendClippedRoute(
        _ rawPoints: [CGPoint],
        clipRect: CGRect,
        to path: CGMutablePath,
        verticalCollector: inout [Int: [(CGFloat, CGFloat)]]?,
        horizontalCollector: inout [Int: [(CGFloat, CGFloat)]]?,
        cornerRadius: CGFloat = 7
    ) {
        guard rawPoints.count >= 2 else { return }

        // Compact near-duplicate consecutive vertices.
        var pts: [CGPoint] = []
        pts.reserveCapacity(rawPoints.count)
        for p in rawPoints {
            if let prev = pts.last, abs(p.x - prev.x) + abs(p.y - prev.y) <= 0.5 {
                continue
            }
            pts.append(p)
        }
        let n = pts.count
        guard n >= 2 else { return }

        // Precompute segment lengths and corner trim radii.
        var segLen = Array(repeating: CGFloat(0), count: n - 1)
        for i in 0..<(n - 1) {
            segLen[i] = abs(pts[i + 1].x - pts[i].x) + abs(pts[i + 1].y - pts[i].y)
        }
        var radii = Array(repeating: CGFloat(0), count: n)
        if n >= 3 {
            for i in 1..<(n - 1) {
                radii[i] = min(cornerRadius, segLen[i - 1] * 0.5, segLen[i] * 0.5)
            }
        }

        // 1. Emit straight segments clipped strictly to `clipRect`.
        for i in 0..<(n - 1) {
            let len = segLen[i]
            guard len > 0.01 else { continue }
            let a = pts[i]
            let b = pts[i + 1]
            let ux = (b.x - a.x) / len
            let uy = (b.y - a.y) / len
            let rStart = radii[i]
            let rEnd = radii[i + 1]
            let sx = a.x + ux * rStart
            let sy = a.y + uy * rStart
            let ex = b.x - ux * rEnd
            let ey = b.y - uy * rEnd

            if abs(a.x - b.x) <= 0.01 {
                // Vertical segment
                let x = a.x
                guard x >= clipRect.minX && x <= clipRect.maxX else { continue }
                let low = max(min(sy, ey), clipRect.minY)
                let high = min(max(sy, ey), clipRect.maxY)
                guard high > low + 0.1 else { continue }
                if verticalCollector != nil {
                    let key = Int((x * 2).rounded())
                    verticalCollector?[key, default: []].append((low, high))
                } else {
                    path.move(to: CGPoint(x: x, y: low))
                    path.addLine(to: CGPoint(x: x, y: high))
                }
            } else if abs(a.y - b.y) <= 0.01 {
                // Horizontal segment
                let y = a.y
                guard y >= clipRect.minY && y <= clipRect.maxY else { continue }
                let low = max(min(sx, ex), clipRect.minX)
                let high = min(max(sx, ex), clipRect.maxX)
                guard high > low + 0.1 else { continue }
                if horizontalCollector != nil {
                    let key = Int((y * 2).rounded())
                    horizontalCollector?[key, default: []].append((low, high))
                } else {
                    path.move(to: CGPoint(x: low, y: y))
                    path.addLine(to: CGPoint(x: high, y: y))
                }
            } else {
                path.move(to: CGPoint(x: sx, y: sy))
                path.addLine(to: CGPoint(x: ex, y: ey))
            }
        }

        // 2. Emit rounded corners only when inside `clipRect`.
        if n >= 3 {
            for i in 1..<(n - 1) {
                let r = radii[i]
                guard r > 0.1 else { continue }
                let corner = pts[i]
                if corner.x + r < clipRect.minX || corner.x - r > clipRect.maxX
                    || corner.y + r < clipRect.minY || corner.y - r > clipRect.maxY
                {
                    continue
                }
                let prev = pts[i - 1]
                let next = pts[i + 1]
                let lenA = segLen[i - 1]
                let lenB = segLen[i]
                guard lenA > 0.01 && lenB > 0.01 else { continue }
                let t1 = CGPoint(
                    x: corner.x + (prev.x - corner.x) * (r / lenA),
                    y: corner.y + (prev.y - corner.y) * (r / lenA)
                )
                let t2 = CGPoint(
                    x: corner.x + (next.x - corner.x) * (r / lenB),
                    y: corner.y + (next.y - corner.y) * (r / lenB)
                )
                path.move(to: t1)
                path.addQuadCurve(to: t2, control: corner)
            }
        }

        // 3. Emit arrowhead only when inside `clipRect`.
        let last = pts[n - 1]
        if last.x + 8 >= clipRect.minX && last.x - 8 <= clipRect.maxX
            && last.y + 5 >= clipRect.minY && last.y - 5 <= clipRect.maxY
        {
            let prev = pts[n - 2]
            let back: CGFloat = prev.x <= last.x ? -6 : 6
            path.move(to: CGPoint(x: last.x + back, y: last.y - 3.5))
            path.addLine(to: last)
            path.addLine(to: CGPoint(x: last.x + back, y: last.y + 3.5))
        }
    }

    /// Merges overlapping axis-aligned segments sharing a lane coordinate and appends them to `path`.
    private static func flushMergedIntervals(
        _ collector: [Int: [(CGFloat, CGFloat)]],
        vertical: Bool,
        to path: CGMutablePath
    ) {
        for (halfCoord, intervals) in collector {
            guard !intervals.isEmpty else { continue }
            let fixed = CGFloat(halfCoord) * 0.5
            let sorted = intervals.sorted { $0.0 < $1.0 }
            var curLow = sorted[0].0
            var curHigh = sorted[0].1
            for span in sorted.dropFirst() {
                if span.0 <= curHigh + 0.5 {
                    if span.1 > curHigh { curHigh = span.1 }
                } else {
                    if vertical {
                        path.move(to: CGPoint(x: fixed, y: curLow))
                        path.addLine(to: CGPoint(x: fixed, y: curHigh))
                    } else {
                        path.move(to: CGPoint(x: curLow, y: fixed))
                        path.addLine(to: CGPoint(x: curHigh, y: fixed))
                    }
                    curLow = span.0
                    curHigh = span.1
                }
            }
            if vertical {
                path.move(to: CGPoint(x: fixed, y: curLow))
                path.addLine(to: CGPoint(x: fixed, y: curHigh))
            } else {
                path.move(to: CGPoint(x: curLow, y: fixed))
                path.addLine(to: CGPoint(x: curHigh, y: fixed))
            }
        }
    }

    /// Builds batched CGPaths (quiet, highlighted chain, quiet stubs, highlighted stubs)
    /// culled and clipped strictly to `clipRect` (in unscaled board coordinates).
    public static func buildBatchedPaths(
        routes: [BoardLayout.Route],
        stubs: [String],
        cells: [String: BoardLayout.Cell],
        geometry: BoardLayout.Geometry,
        look: BoardFocusLook,
        clipRect: CGRect
    ) -> (quiet: CGPath, chain: CGPath, quietStubs: CGPath, ownStubs: CGPath) {
        let quiet = CGMutablePath()
        let chain = CGMutablePath()
        let quietStubs = CGMutablePath()
        let ownStubs = CGMutablePath()

        var quietVerticals: [Int: [(CGFloat, CGFloat)]]? = [:]
        var quietHorizontals: [Int: [(CGFloat, CGFloat)]]? = [:]
        var noVertical: [Int: [(CGFloat, CGFloat)]]? = nil
        var noHorizontal: [Int: [(CGFloat, CGFloat)]]? = nil

        for route in routes where route.bounds.intersects(clipRect) {
            if look.inChain(route.edge) {
                appendClippedRoute(
                    route.points,
                    clipRect: clipRect,
                    to: chain,
                    verticalCollector: &noVertical,
                    horizontalCollector: &noHorizontal
                )
            } else {
                appendClippedRoute(
                    route.points,
                    clipRect: clipRect,
                    to: quiet,
                    verticalCollector: &quietVerticals,
                    horizontalCollector: &quietHorizontals
                )
            }
        }

        if let quietVerticals {
            flushMergedIntervals(quietVerticals, vertical: true, to: quiet)
        }
        if let quietHorizontals {
            flushMergedIntervals(quietHorizontals, vertical: false, to: quiet)
        }

        let port = min(8, geometry.cardHeight / 8)
        for id in stubs {
            guard let cell = cells[id] else { continue }
            let origin = geometry.origin(cell)
            let y = origin.y + geometry.cardHeight / 2 - port
            let stubBounds = CGRect(x: origin.x - 18, y: y - 4, width: 18, height: 8)
            guard stubBounds.intersects(clipRect) else { continue }
            let target = look.standing(id) == .own ? ownStubs : quietStubs
            target.move(to: CGPoint(x: origin.x - 16, y: y))
            target.addLine(to: CGPoint(x: origin.x - 2, y: y))
        }

        return (quiet, chain, quietStubs, ownStubs)
    }

    /// Draws culled batched routes directly into a `CGContext` (used for CoreGraphics rendering and benchmarks).
    public static func draw(
        in context: CGContext,
        routes: [BoardLayout.Route],
        stubs: [String],
        cells: [String: BoardLayout.Cell],
        geometry: BoardLayout.Geometry,
        look: BoardFocusLook,
        clipRect: CGRect,
        quietColor: CGColor,
        accentColor: CGColor
    ) {
        let batched = buildBatchedPaths(
            routes: routes,
            stubs: stubs,
            cells: cells,
            geometry: geometry,
            look: look,
            clipRect: clipRect
        )
        context.saveGState()
        context.setLineCap(.round)
        context.setLineJoin(.round)

        if !batched.quiet.isEmpty {
            context.setStrokeColor(quietColor)
            context.setLineWidth(1.2)
            context.addPath(batched.quiet)
            context.strokePath()
        }
        if !batched.chain.isEmpty {
            context.setStrokeColor(accentColor)
            context.setLineWidth(2.0)
            context.addPath(batched.chain)
            context.strokePath()
        }
        if !batched.quietStubs.isEmpty {
            context.setStrokeColor(quietColor)
            context.setLineWidth(1.5)
            context.setLineDash(phase: 0, lengths: [3, 3])
            context.addPath(batched.quietStubs)
            context.strokePath()
        }
        if !batched.ownStubs.isEmpty {
            context.setStrokeColor(accentColor)
            context.setLineWidth(1.5)
            context.setLineDash(phase: 0, lengths: [3, 3])
            context.addPath(batched.ownStubs)
            context.strokePath()
        }
        context.restoreGState()
    }
}

/// Single-Canvas line overlay rendered for the currently active vertical band.
/// Never creates one view per line, and stays well within Metal texture size limits.
public struct BoardLinesCanvas: View {
    public let routes: [BoardLayout.Route]
    public let stubs: [String]
    public let cells: [String: BoardLayout.Cell]
    public let geometry: BoardLayout.Geometry
    public let look: BoardFocusLook
    public let colors: BoardColors
    /// Vertical slice in unscaled board coordinates that this Canvas covers.
    public let bandOriginY: CGFloat
    public let bandHeight: CGFloat
    public let zoom: CGFloat

    public init(
        routes: [BoardLayout.Route],
        stubs: [String],
        cells: [String: BoardLayout.Cell],
        geometry: BoardLayout.Geometry,
        look: BoardFocusLook,
        colors: BoardColors,
        bandOriginY: CGFloat,
        bandHeight: CGFloat,
        zoom: CGFloat = 1.0
    ) {
        self.routes = routes
        self.stubs = stubs
        self.cells = cells
        self.geometry = geometry
        self.look = look
        self.colors = colors
        self.bandOriginY = bandOriginY
        self.bandHeight = bandHeight
        self.zoom = zoom
    }

    public var body: some View {
        Canvas { context, size in
            let safeZoom = max(0.25, zoom)
            context.scaleBy(x: safeZoom, y: safeZoom)
            // Shift so y = bandOriginY maps to top of the band (leaving gapY headroom above row 0).
            context.translateBy(x: 0, y: geometry.gapY - bandOriginY)

            let clipRect = CGRect(
                x: -32,
                y: bandOriginY - geometry.gapY - 32,
                width: (size.width / safeZoom) + 64,
                height: (size.height / safeZoom) + 64
            )

            let batched = BoardLineRenderer.buildBatchedPaths(
                routes: routes,
                stubs: stubs,
                cells: cells,
                geometry: geometry,
                look: look,
                clipRect: clipRect
            )

            let quietColor = colors.borderControl.opacity(look.selected == nil ? 1.0 : 0.35)
            let quietStyle = StrokeStyle(lineWidth: 1.2, lineCap: .round, lineJoin: .round)
            let chainStyle = StrokeStyle(lineWidth: 2.0, lineCap: .round, lineJoin: .round)
            let stubStyle = StrokeStyle(lineWidth: 1.5, lineCap: .round, dash: [3, 3])

            if !batched.quiet.isEmpty {
                context.stroke(Path(batched.quiet), with: .color(quietColor), style: quietStyle)
            }
            if !batched.chain.isEmpty {
                context.stroke(Path(batched.chain), with: .color(colors.accent), style: chainStyle)
            }
            if !batched.quietStubs.isEmpty {
                context.stroke(Path(batched.quietStubs), with: .color(quietColor), style: stubStyle)
            }
            if !batched.ownStubs.isEmpty {
                context.stroke(Path(batched.ownStubs), with: .color(colors.accent), style: stubStyle)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
