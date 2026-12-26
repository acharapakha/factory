import CoreGraphics
import FactoryBoard
import Foundation

#if os(macOS)
import AppKit
import SwiftUI
#endif

@main
enum FactoryBoardDemoMain {
    static func main() {
        let args = CommandLine.arguments
        if args.contains("--gui") {
            #if os(macOS)
            runGUI(stress: args.contains("--stress"))
            #else
            print("GUI mode is only supported on macOS.")
            #endif
        } else {
            runBenchmark()
        }
    }

    /// Measures 500 tickets with 1,500 dependencies:
    /// 1) Full pure layout (assess + priority/age order + columns + cell placement + line routing)
    /// 2) Scroll frame rendering across the full height of the board (culling + card + batched line rasterization)
    static func runBenchmark() {
        let projects = BoardSampleData.stressDataset(ticketCount: 500, dependencyCount: 1_500)
        let depCount = projects[0].tickets.reduce(0) { $0 + $1.dependsOn.count }
        let geometry = BoardLayout.Geometry(
            columnWidth: 210,
            cardHeight: 114,
            gapY: 18,
            gutters: [0, 26, 28, 44, 44, 26]
        )

        // Warm up once, then measure 10 full layout passes.
        _ = measureLayout(projects: projects, geometry: geometry)

        var layoutTimesMs: [Double] = []
        var latestSnapshot: BoardSnapshot?
        var latestScene: BoardLayout.Scene?

        for _ in 0..<10 {
            let (ms, snapshot, scene) = measureLayout(projects: projects, geometry: geometry)
            layoutTimesMs.append(ms)
            latestSnapshot = snapshot
            latestScene = scene
        }

        guard let snapshot = latestSnapshot, let scene = latestScene else { return }

        let layoutSorted = layoutTimesMs.sorted()
        let layoutAvg = layoutTimesMs.reduce(0, +) / Double(layoutTimesMs.count)
        let layoutMax = layoutSorted.last ?? 0

        // Measure 60 scroll frames sweeping from top to bottom of the 500-ticket board
        // into an offscreen 1440x900 2x RGBA bitmap (matching a real display viewport).
        let viewportWidth = 1440
        let viewportHeight = 900
        let scrollFrames = 60
        let maxScrollY = max(0, scene.contentSize.height - CGFloat(viewportHeight))
        let look = BoardFocusLook(snapshot: snapshot, selected: nil)
        let calmRoutes = BoardLineRenderer.visibleRoutes(
            from: scene.routes,
            cardsByID: snapshot.cardsByID,
            look: look
        )
        let allRoutes = scene.routes

        let calmStats = measureScrollSweep(
            routes: calmRoutes,
            scene: scene,
            geometry: geometry,
            look: look,
            viewportWidth: viewportWidth,
            viewportHeight: viewportHeight,
            scrollFrames: scrollFrames,
            maxScrollY: maxScrollY,
            verbose: false
        )
        let allStats = measureScrollSweep(
            routes: allRoutes,
            scene: scene,
            geometry: geometry,
            look: look,
            viewportWidth: viewportWidth,
            viewportHeight: viewportHeight,
            scrollFrames: scrollFrames,
            maxScrollY: maxScrollY,
            verbose: CommandLine.arguments.contains("--verbose")
        )

        print("FactoryBoard Benchmark")
        print("  Tickets: \(projects[0].tickets.count), Dependencies: \(depCount), Routed edges: \(scene.routes.count)")
        print("  Board size: \(Int(scene.contentSize.width)) x \(Int(scene.contentSize.height)) pt (\(scene.maxRow + 1) rows)")
        print(String(format: "  Layout (10 runs): avg %.2f ms, min %.2f ms, max %.2f ms (budget < 50.00 ms)", layoutAvg, layoutSorted.first ?? 0, layoutMax))
        print(String(format: "  Scroll render (60 frames, calm %d trouble routes): avg %.2f ms, p95 %.2f ms, max %.2f ms (budget < 16.00 ms)", calmRoutes.count, calmStats.avg, calmStats.p95, calmStats.max))
        print(String(format: "  Scroll render (60 frames, all %d routes): avg %.2f ms, p95 %.2f ms, max %.2f ms (budget < 16.00 ms)", allRoutes.count, allStats.avg, allStats.p95, allStats.max))
    }

    private static func measureScrollSweep(
        routes: [BoardLayout.Route],
        scene: BoardLayout.Scene,
        geometry: BoardLayout.Geometry,
        look: BoardFocusLook,
        viewportWidth: Int,
        viewportHeight: Int,
        scrollFrames: Int,
        maxScrollY: CGFloat,
        verbose: Bool
    ) -> (avg: Double, p95: Double, max: Double) {
        guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                  data: nil,
                  width: viewportWidth,
                  height: viewportHeight,
                  bitsPerComponent: 8,
                  bytesPerRow: viewportWidth * 4,
                  space: colorSpace,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              )
        else {
            return (0, 0, 0)
        }

        let quietCG = CGColor(colorSpace: colorSpace, components: [0.58, 0.64, 0.72, 1.0])!
        let accentCG = CGColor(colorSpace: colorSpace, components: [0.11, 0.31, 0.85, 1.0])!
        let cardFillCG = CGColor(colorSpace: colorSpace, components: [1.0, 1.0, 1.0, 1.0])!
        let cardStrokeCG = CGColor(colorSpace: colorSpace, components: [0.84, 0.86, 0.90, 1.0])!

        var frameTimesMs: [Double] = []
        frameTimesMs.reserveCapacity(scrollFrames)

        for frame in 0..<scrollFrames {
            let progress = CGFloat(frame) / CGFloat(max(1, scrollFrames - 1))
            let scrollY = progress * maxScrollY
            let visibleRect = CGRect(
                x: 0,
                y: scrollY,
                width: CGFloat(viewportWidth),
                height: CGFloat(viewportHeight)
            )

            let t0 = ContinuousClock.now
            ctx.saveGState()
            ctx.clear(CGRect(x: 0, y: 0, width: viewportWidth, height: viewportHeight))
            ctx.translateBy(x: 0, y: -scrollY + geometry.gapY)

            let tLines0 = ContinuousClock.now
            BoardLineRenderer.draw(
                in: ctx,
                routes: routes,
                stubs: scene.stubIDs,
                cells: scene.cells,
                geometry: geometry,
                look: look,
                clipRect: visibleRect.insetBy(dx: -32, dy: -32),
                quietColor: quietCG,
                accentColor: accentCG
            )
            let tLines1 = ContinuousClock.now

            let firstRow = max(0, Int(floor((scrollY - geometry.gapY) / geometry.pitch)))
            let lastRow = min(scene.maxRow, Int(ceil((scrollY + CGFloat(viewportHeight)) / geometry.pitch)))
            if firstRow <= lastRow {
                ctx.setFillColor(cardFillCG)
                ctx.setStrokeColor(cardStrokeCG)
                ctx.setLineWidth(1.0)
                for row in firstRow...lastRow where row < scene.cardsByRow.count {
                    for id in scene.cardsByRow[row] {
                        guard let cell = scene.cells[id] else { continue }
                        let origin = geometry.origin(cell)
                        let rect = CGRect(
                            x: origin.x,
                            y: origin.y,
                            width: geometry.columnWidth,
                            height: geometry.cardHeight
                        )
                        let cardPath = CGPath(roundedRect: rect, cornerWidth: 8, cornerHeight: 8, transform: nil)
                        ctx.addPath(cardPath)
                        ctx.drawPath(using: .fillStroke)
                    }
                }
            }
            ctx.restoreGState()
            let elapsed = ContinuousClock.now - t0
            let ms = Double(elapsed.components.seconds) * 1000.0
                + Double(elapsed.components.attoseconds) / 1e15
            if verbose && ms > 5.0 {
                let lineElapsed = tLines1 - tLines0
                let lineMs = Double(lineElapsed.components.seconds) * 1000.0
                    + Double(lineElapsed.components.attoseconds) / 1e15
                print(String(format: "    frame %2d (y=%.0f): total %.2f ms (lines %.2f ms, cards %.2f ms)", frame, scrollY, ms, lineMs, ms - lineMs))
            }
            frameTimesMs.append(ms)
        }

        let sorted = frameTimesMs.sorted()
        let avg = frameTimesMs.reduce(0, +) / Double(max(1, frameTimesMs.count))
        let p95 = sorted[min(sorted.count - 1, Int(Double(sorted.count) * 0.95))]
        let maxVal = sorted.last ?? 0
        return (avg, p95, maxVal)
    }

    private static func measureLayout(
        projects: [BoardProjectInput],
        geometry: BoardLayout.Geometry
    ) -> (Double, BoardSnapshot, BoardLayout.Scene) {
        let start = ContinuousClock.now
        let snapshot = BoardEngine.build(projects: projects, now: BoardSampleData.referenceNow)
        let project = snapshot.projects[0]
        let columns = (0..<5).map { project.cards(inColumn: $0).map(\.id) }
        let edges = project.cards.flatMap { card in
            card.links.waitsFor.map { BoardLayout.Edge(from: $0, to: card.id) }
        }
        let scene = BoardLayout.Scene(
            columns: columns,
            edges: edges,
            unresolvedOrExternalIDs: [],
            geometry: geometry
        )
        let elapsed = ContinuousClock.now - start
        let ms = Double(elapsed.components.seconds) * 1000.0
            + Double(elapsed.components.attoseconds) / 1e15
        return (ms, snapshot, scene)
    }

    #if os(macOS)
    @MainActor
    static func runGUI(stress: Bool) {
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)

        let projects = stress
            ? BoardSampleData.stressDataset(ticketCount: 500, dependencyCount: 1_500)
            : BoardSampleData.sampleProjects()
        let snapshot = BoardEngine.build(projects: projects, now: BoardSampleData.referenceNow)

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = stress ? "FactoryBoard Stress (500 tickets)" : "FactoryBoard Demo"
        window.center()
        window.contentView = NSHostingView(
            rootView: MacBoardView(
                snapshot: snapshot,
                foldLongColumns: !stress,
                onOpenCard: { id in print("Open card: \(id)") },
                onStartTicket: { id in print("Start ticket: \(id)") },
                onRetrySource: { id in print("Retry source: \(id)") }
            )
        )
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
        app.run()
    }
    #endif
}
