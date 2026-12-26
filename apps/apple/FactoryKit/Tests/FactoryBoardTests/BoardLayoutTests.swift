import CoreGraphics
import FactoryBoard
import Foundation
import Testing

@Suite("Board Engine, Layout, Tints, and Performance")
struct BoardLayoutTests {
    /// Why: columns, card states, unknown/missing/cancelled dependencies, circles, and reading order
    /// must match the board specification so owners act on accurate facts.
    @Test func fullBoardStatesColumnsAndWording() throws {
        let snapshot = BoardEngine.build(projects: BoardSampleData.sampleProjects(), now: BoardSampleData.referenceNow)
        let harbor = try #require(snapshot.projects.first { $0.id == "harbor" })
        let beacon = try #require(snapshot.projects.first { $0.id == "beacon" })

        // Column 0: trouble (stuck before needsYou)
        #expect(harbor.cards(inColumn: 0).map(\.id) == ["HB-101", "HB-102"])
        #expect(snapshot.cardsByID["HB-101"]?.state == .stuck)
        #expect(snapshot.cardsByID["HB-102"]?.state == .needsYou)

        // Column 1: under way
        #expect(harbor.cards(inColumn: 1).map(\.id) == ["HB-103"])
        #expect(snapshot.cardsByID["HB-103"]?.state == .working)

        // Column 2: ready (ordered by priority then age: HB-104 urgent before HB-105 medium)
        #expect(harbor.cards(inColumn: 2).map(\.id) == ["HB-104", "HB-105"])
        #expect(snapshot.cardsByID["HB-104"]?.state == .ready)
        #expect(snapshot.cardsByID["HB-104"]?.doneDepCount == 1)

        // Column 3: blocked step 1 (HB-106 waits on working HB-103 + ready HB-104; HB-108 waits on missing EXT-404)
        #expect(harbor.cards(inColumn: 3).map(\.id) == ["HB-106", "HB-108"])
        #expect(snapshot.cardsByID["HB-108"]?.links.isFree == false)
        #expect(snapshot.cardsByID["HB-108"]?.links.unresolved == ["EXT-404"])

        // Column 4: blocked step 2+ (HB-107 waits on blocked HB-106; HB-109 & HB-110 form a circle)
        #expect(harbor.cards(inColumn: 4).map(\.id) == ["HB-107", "HB-109", "HB-110"])
        #expect(harbor.circles == [["HB-109", "HB-110"]])

        // Aside: unknown tracker state
        #expect(harbor.aside.map(\.id) == ["HB-111"])
        #expect(snapshot.cardsByID["HB-111"]?.state == .unknown)

        // Finished: done ticket excluded from open cards
        #expect(harbor.finished.map(\.id) == ["HB-99"])
        #expect(snapshot.cardsByID["HB-99"]?.state == .done)

        // Stale/unreachable source marks ready tickets as `wasReady` with clock time
        #expect(beacon.cards(inColumn: 2).map(\.id) == ["BC-201"])
        #expect(snapshot.cardsByID["BC-201"]?.state == .wasReady)
        #expect(snapshot.cardsByID["BC-201"]?.isOld == true)

        // Cross-project dependency names the other project
        let bc202 = try #require(snapshot.cardsByID["BC-202"])
        #expect(BoardEngine.waitsWords(for: bc202, in: snapshot) == "Waits for BC-201, HB-101 in Harbor")
        #expect(BoardEngine.sentenceRelations(for: bc202, in: snapshot) == "Waits for BC-201 and HB-101 in Harbor.")

        // Every open card is reachable in readingOrder
        let allOpen = Set(snapshot.projects.flatMap(\.cards).map(\.id))
        #expect(Set(snapshot.readingOrder) == allOpen)
    }

    /// Why: arriving tickets must take free cells without moving existing cards under the owner's pointer.
    @Test func newTicketsKeepExistingCellsFixed() {
        let initialColumns = [
            ["T-1"],
            ["T-2"],
            ["T-3", "T-4"],
            ["T-5"],
            ["T-6"],
        ]
        let initialEdges = [
            BoardLayout.Edge(from: "T-3", to: "T-5"),
            BoardLayout.Edge(from: "T-5", to: "T-6"),
        ]
        let before = BoardLayout.place(initialColumns, edges: initialEdges)

        let updatedColumns = [
            ["T-0", "T-1"],
            ["T-2"],
            ["T-3", "T-3B", "T-4"],
            ["T-5", "T-5B"],
            ["T-6", "T-6B"],
        ]
        let updatedEdges = initialEdges + [
            BoardLayout.Edge(from: "T-3B", to: "T-5B"),
            BoardLayout.Edge(from: "T-5B", to: "T-6B"),
        ]
        let after = BoardLayout.place(updatedColumns, edges: updatedEdges, kept: before)

        for (id, cell) in before {
            #expect(after[id] == cell, "Card \(id) moved from \(cell) to \(String(describing: after[id]))")
        }
        #expect(Set(after.values).count == after.count, "No two cards may share a cell")
    }

    /// Why: a dependency line crossing over a card hides its title; every segment must stay strictly in gutters/gaps.
    @Test func routedLinesNeverCrossAnyCard() {
        let datasets = [
            BoardSampleData.sampleProjects(),
            BoardSampleData.stressDataset(ticketCount: 120, dependencyCount: 360),
        ]
        let geometry = BoardLayout.Geometry(
            columnWidth: 210,
            cardHeight: 114,
            gapY: 18,
            gutters: [0, 26, 28, 44, 44, 26]
        )

        for projects in datasets {
            let snapshot = BoardEngine.build(projects: projects, now: BoardSampleData.referenceNow)
            for project in snapshot.projects {
                let columns = (0..<5).map { project.cards(inColumn: $0).map(\.id) }
                let edges = project.cards.flatMap { card in
                    card.links.waitsFor.map { BoardLayout.Edge(from: $0, to: card.id) }
                }
                let cells = BoardLayout.place(columns, edges: edges)
                #expect(Set(cells.values).count == cells.count, "One card per cell")

                let cardFrames = cells.mapValues { cell in
                    CGRect(
                        origin: geometry.origin(cell),
                        size: CGSize(width: geometry.columnWidth, height: geometry.cardHeight)
                    ).insetBy(dx: 1, dy: 1)
                }

                let routes = BoardLayout.route(edges, cells: cells, in: geometry)
                let expectedRouteCount = edges.count { cells[$0.from] != nil && cells[$0.to] != nil }
                #expect(routes.count == expectedRouteCount)

                for route in routes {
                    for (a, b) in zip(route.points, route.points.dropFirst()) {
                        let segment = CGRect(
                            x: min(a.x, b.x),
                            y: min(a.y, b.y),
                            width: abs(a.x - b.x),
                            height: abs(a.y - b.y)
                        ).insetBy(dx: -0.1, dy: -0.1)
                        let crossed = cardFrames.first { $0.value.intersects(segment) }
                        #expect(crossed == nil, "Route \(route.edge) crossed card \(crossed?.key ?? "")")
                    }
                }
            }
        }
    }

    /// Why: keyboard navigation walks up/down in reading order, left to blockers, right to dependents,
    /// and left-then-right returns to the exact card the owner came from.
    @Test func keyboardWalkingFollowsLinesAndReturnsViaTrail() throws {
        let snapshot = BoardEngine.build(projects: BoardSampleData.sampleProjects(), now: BoardSampleData.referenceNow)
        let links: (String) -> BoardLinks? = { snapshot.cardsByID[$0]?.links }

        // First step from nil lands on the first card
        let first = try #require(BoardWalk.step(.down, from: nil, order: snapshot.readingOrder, links: links, trail: []))
        #expect(first.to == snapshot.readingOrder[0])
        #expect(BoardWalk.step(.up, from: snapshot.readingOrder[0], order: snapshot.readingOrder, links: links, trail: []) == nil)

        // Left from HB-106 goes to one of its blockers (HB-103 or HB-104)
        let back = try #require(BoardWalk.step(.back, from: "HB-106", order: snapshot.readingOrder, links: links, trail: []))
        #expect(snapshot.cardsByID["HB-106"]?.links.waitsFor.contains(back.to) == true)
        #expect(back.trail == ["HB-106"])

        // Right from that blocker returns straight back to HB-106 and pops the trail
        let returned = try #require(BoardWalk.step(.ahead, from: back.to, order: snapshot.readingOrder, links: links, trail: back.trail))
        #expect(returned.to == "HB-106")
        #expect(returned.trail.isEmpty)
    }

    /// Why: on dark blue surfaces, raw gold turns green (the color of Ready); dark tint mixing adds
    /// warm red first so `needsYou` keeps higher red than green and stays distinct from `ready`.
    @Test func tintMixingKeepsDarkNeedsYouWarmAndDistinctFromReady() throws {
        // Pure yellow-gold muted tone over a dark blue surface turns greenish without the warm red pre-mix.
        let darkBlueSurface = try #require(BoardRGBA(hex: "#142038"))
        let goldTone = BoardToneTokens(
            muted: try #require(BoardRGBA(hex: "#eab30840")),
            text: try #require(BoardRGBA(hex: "#fde047")),
            dot: try #require(BoardRGBA(hex: "#facc15"))
        )
        let redTone = BoardToneTokens(
            muted: try #require(BoardRGBA(hex: "#dc262655")),
            text: try #require(BoardRGBA(hex: "#fca5a5")),
            dot: try #require(BoardRGBA(hex: "#ef4444"))
        )
        let greenTone = BoardToneTokens(
            muted: try #require(BoardRGBA(hex: "#16a34a40")),
            text: try #require(BoardRGBA(hex: "#86efac")),
            dot: try #require(BoardRGBA(hex: "#22c55e"))
        )
        let tokens = BoardTintTokens(
            background: try #require(BoardRGBA(hex: "#0d1526")),
            surface: darkBlueSurface,
            border: try #require(BoardRGBA(hex: "#2d3b55")),
            textSecondary: try #require(BoardRGBA(hex: "#94a3b8")),
            info: greenTone,
            running: greenTone,
            waitingForHuman: goldTone,
            failed: redTone,
            done: greenTone
        )
        let mixedCards = BoardColorMix.cardColors(from: tokens)
        let darkNeedsYou = try #require(mixedCards[.needsYou]?.background)
        let unWarmed = BoardColorMix.over(goldTone.muted, base: darkBlueSurface, part: 1.1)
        #expect(darkNeedsYou.r > unWarmed.r + 0.05, "Dark needsYou must warm the dark blue surface with red before mixing gold")
        #expect(darkNeedsYou.r > darkNeedsYou.g, "Dark needsYou background must stay warm gold, not green")
        #expect(darkNeedsYou != mixedCards[.ready]?.background)

        // Exact alpha compositing check matching tints.ts `over`
        let halfRed = BoardRGBA(r: 1, g: 0, b: 0, a: 0.5)
        let black = BoardRGBA(r: 0, g: 0, b: 0, a: 1)
        let mixed = BoardColorMix.over(halfRed, base: black, part: 1.0)
        #expect(mixed.hexRGB == "#800000")
    }

    /// Why: with more than 16 lines and no selected card, only lines starting from trouble cards are drawn
    /// so the board remains readable; selecting a card reveals all lines so its chain stands out.
    @Test func calmLineLimitFiltersAtRestAndShowsOnSelection() {
        let snapshot = BoardEngine.build(
            projects: BoardSampleData.stressDataset(ticketCount: 60, dependencyCount: 90),
            now: BoardSampleData.referenceNow
        )
        let project = snapshot.projects[0]
        let columns = (0..<5).map { project.cards(inColumn: $0).map(\.id) }
        let edges = project.cards.flatMap { card in
            card.links.waitsFor.map { BoardLayout.Edge(from: $0, to: card.id) }
        }
        let geometry = BoardLayout.Geometry(columnWidth: 200, cardHeight: 110, gapY: 18, gutters: [0, 26, 28, 44, 44, 26])
        let scene = BoardLayout.Scene(columns: columns, edges: edges, unresolvedOrExternalIDs: [], geometry: geometry)
        #expect(scene.routes.count > BoardLineRenderer.calmLineLimit)

        let atRestLook = BoardFocusLook(snapshot: snapshot, selected: nil)
        let atRestRoutes = BoardLineRenderer.visibleRoutes(
            from: scene.routes,
            cardsByID: snapshot.cardsByID,
            look: atRestLook
        )
        #expect(atRestRoutes.allSatisfy { snapshot.cardsByID[$0.edge.from]?.state.isTrouble == true })
        #expect(atRestRoutes.count < scene.routes.count)

        let selectedID = project.cards.last!.id
        let selectedLook = BoardFocusLook(snapshot: snapshot, selected: selectedID)
        let selectedRoutes = BoardLineRenderer.visibleRoutes(
            from: scene.routes,
            cardsByID: snapshot.cardsByID,
            look: selectedLook
        )
        #expect(selectedRoutes.count == scene.routes.count)
    }

    /// Why: 500 tickets with 1,500 dependencies must lay out in under 50 ms and render every scroll frame
    /// under 16 ms so large projects stay responsive.
    @Test func stress500Tickets1500DependenciesMeetsPerformanceBudget() throws {
        let projects = BoardSampleData.stressDataset(ticketCount: 500, dependencyCount: 1_500)
        let depCount = projects[0].tickets.reduce(0) { $0 + $1.dependsOn.count }
        #expect(projects[0].tickets.count == 500)
        #expect(depCount == 1_500)

        let geometry = BoardLayout.Geometry(
            columnWidth: 210,
            cardHeight: 114,
            gapY: 18,
            gutters: [0, 26, 28, 44, 44, 26]
        )

        // Warm up once, then time layout.
        let t0 = ContinuousClock.now
        let snapshot = BoardEngine.build(projects: projects, now: BoardSampleData.referenceNow)
        let project = snapshot.projects[0]
        let columns = (0..<5).map { project.cards(inColumn: $0).map(\.id) }
        let edges = project.cards.flatMap { card in
            card.links.waitsFor.map { BoardLayout.Edge(from: $0, to: card.id) }
        }
        let scene = BoardLayout.Scene(columns: columns, edges: edges, unresolvedOrExternalIDs: [], geometry: geometry)
        let layoutElapsed = ContinuousClock.now - t0
        let layoutMs = Double(layoutElapsed.components.seconds) * 1000.0
            + Double(layoutElapsed.components.attoseconds) / 1e15

        #expect(scene.cells.count == 500)
        #expect(scene.routes.count == 1_500)
        #expect(layoutMs < 50.0, "Layout took \(layoutMs) ms, expected < 50 ms")

        // Measure 30 scroll frames across the entire board height with all 1,500 routes enabled.
        let viewportW = 1440
        let viewportH = 900
        let colorSpace = try #require(CGColorSpace(name: CGColorSpace.sRGB))
        let ctx = try #require(CGContext(
            data: nil,
            width: viewportW,
            height: viewportH,
            bitsPerComponent: 8,
            bytesPerRow: viewportW * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ))
        let quietCG = CGColor(colorSpace: colorSpace, components: [0.58, 0.64, 0.72, 1.0])!
        let accentCG = CGColor(colorSpace: colorSpace, components: [0.11, 0.31, 0.85, 1.0])!
        let look = BoardFocusLook(snapshot: snapshot, selected: nil)
        let maxScrollY = max(0, scene.contentSize.height - CGFloat(viewportH))

        var maxFrameMs: Double = 0
        for step in 0..<30 {
            let scrollY = (CGFloat(step) / 29.0) * maxScrollY
            let visibleRect = CGRect(x: 0, y: scrollY, width: CGFloat(viewportW), height: CGFloat(viewportH))

            let f0 = ContinuousClock.now
            ctx.saveGState()
            ctx.clear(CGRect(x: 0, y: 0, width: viewportW, height: viewportH))
            ctx.translateBy(x: 0, y: -scrollY + geometry.gapY)
            BoardLineRenderer.draw(
                in: ctx,
                routes: scene.routes,
                stubs: scene.stubIDs,
                cells: scene.cells,
                geometry: geometry,
                look: look,
                clipRect: visibleRect.insetBy(dx: -32, dy: -32),
                quietColor: quietCG,
                accentColor: accentCG
            )
            ctx.restoreGState()
            let fElapsed = ContinuousClock.now - f0
            let fMs = Double(fElapsed.components.seconds) * 1000.0
                + Double(fElapsed.components.attoseconds) / 1e15
            if fMs > maxFrameMs { maxFrameMs = fMs }
        }

        #expect(maxFrameMs < 16.0, "Max scroll frame took \(maxFrameMs) ms, expected < 16 ms")
    }
}
