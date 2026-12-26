import Foundation

/// Pure dependency graph analysis, priority ordering, and board construction.
/// Uses Tarjan's SCC + condensation DAG + bitset reachability so 500 tickets and 1,500
/// dependencies evaluate in a few milliseconds with zero exponential blowup.
public enum BoardEngine {
    /// Known tracker origins. A ticket link is kept only when its origin matches the tracker.
    private static let trackerOrigins: [String: (name: String, origin: String)] = [
        "linear": (name: "Linear", origin: "https://linear.app"),
    ]

    public static func trackerName(for sourceKind: String) -> String {
        trackerOrigins[sourceKind]?.name ?? sourceKind
    }

    public static func validatedURL(_ raw: String?, sourceKind: String) -> String? {
        guard let raw,
              let expectedOrigin = trackerOrigins[sourceKind]?.origin,
              let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              let host = url.host?.lowercased()
        else {
            return nil
        }
        let portPart = url.port.map { ":\($0)" } ?? ""
        let origin = "\(scheme)://\(host)\(portPart)"
        return origin == expectedOrigin ? raw : nil
    }

    /// Stable priority-then-age sort: urgent -> high -> medium -> low -> none, then oldest first.
    public static func sortTickets(_ tickets: [BoardTicketInput]) -> [BoardTicketInput] {
        tickets.enumerated()
            .sorted { lhs, rhs in
                let a = lhs.element
                let b = rhs.element
                if a.priority.sortRank != b.priority.sortRank {
                    return a.priority.sortRank < b.priority.sortRank
                }
                if a.createdAt != b.createdAt {
                    return a.createdAt < b.createdAt
                }
                return lhs.offset < rhs.offset
            }
            .map(\.element)
    }

    /// Whether a ticket's tracker dependencies alone allow it to be ready (every dep is closed).
    /// Cancelled and unknown dependencies are never ready.
    public static func isTrackerReady(_ ticket: BoardTicketInput) -> Bool {
        ticket.dependsOn.allSatisfy { $0.state == .closed }
    }

    // MARK: - Queue view (exact agreement with apps/web/src/page/queue-view.ts)

    /// Evaluates a tracker ticket list using the same rules as the web board's `queueOf`.
    /// Sorts tickets by priority then age first when `sort` is true.
    public static func queueView(
        tickets rawTickets: [BoardTicketInput],
        sourceKind: String = "linear",
        activeKeys: Set<String> = [],
        current: Bool = true,
        sort: Bool = true
    ) -> BoardQueueView {
        let tickets = sort ? sortTickets(rawTickets) : rawTickets
        let count = tickets.count
        var indexByKey: [String: Int] = Dictionary(minimumCapacity: count)
        for (idx, ticket) in tickets.enumerated() {
            if indexByKey[ticket.key] == nil {
                indexByKey[ticket.key] = idx
            }
        }

        // Open dependency adjacency within `tickets` (matching `allBefore` in queue-view.ts).
        var openAdj = Array(repeating: [Int](), count: count)
        var holdsUpByKey: [String: [String]] = Dictionary(minimumCapacity: count)
        for (i, ticket) in tickets.enumerated() {
            var seenDep = Set<Int>()
            for dep in ticket.dependsOn where dep.state == .open {
                holdsUpByKey[dep.key, default: []].append(ticket.key)
                if let targetIdx = indexByKey[dep.key], seenDep.insert(targetIdx).inserted {
                    openAdj[i].append(targetIdx)
                }
            }
        }

        // Tarjan's SCC gives exact mutually reachable components in O(V + E).
        let scc = computeSCCs(count: count, adjacency: openAdj)
        var circleByIndex = Array(repeating: [String](), count: count)
        for members in scc.components {
            let hasCycle = members.count > 1 || (members.count == 1 && openAdj[members[0]].contains(members[0]))
            guard hasCycle else { continue }
            let orderedKeys = members.sorted().map { tickets[$0].key }
            for member in members {
                circleByIndex[member] = orderedKeys
            }
        }

        var cards: [BoardQueueCard] = []
        cards.reserveCapacity(count)

        for (i, ticket) in tickets.enumerated() {
            guard ticket.trackerState == .unstarted, !activeKeys.contains(ticket.key) else { continue }

            let blockers: [BoardBlocker] = ticket.dependsOn.compactMap { dep in
                guard dep.state != .closed else { return nil }
                let targetIdx = indexByKey[dep.key]
                let target = targetIdx.map { tickets[$0] }
                let working = activeKeys.contains(dep.key) || target?.trackerState == .started
                let shown = target != nil && !working
                let title = target?.title

                if dep.state == .cancelled {
                    return BoardBlocker(
                        key: dep.key,
                        title: title,
                        shown: shown,
                        state: .look,
                        says: "Cancelled, so it was never done. Somebody should look."
                    )
                }
                if dep.state != .open {
                    return BoardBlocker(
                        key: dep.key,
                        title: title,
                        shown: shown,
                        state: .look,
                        says: "Its state is unknown. Somebody should look."
                    )
                }
                if working {
                    return BoardBlocker(
                        key: dep.key,
                        title: title,
                        shown: shown,
                        state: .working,
                        says: "In progress"
                    )
                }
                guard let target else {
                    return BoardBlocker(
                        key: dep.key,
                        title: nil,
                        shown: false,
                        state: .waiting,
                        says: "Open"
                    )
                }
                if !isTrackerReady(target) {
                    return BoardBlocker(
                        key: dep.key,
                        title: title,
                        shown: shown,
                        state: .waiting,
                        says: "Waits for others itself"
                    )
                }
                return current
                    ? BoardBlocker(key: dep.key, title: title, shown: shown, state: .ready, says: "Ready to pick up")
                    : BoardBlocker(key: dep.key, title: title, shown: shown, state: .wasReady, says: "Was ready to pick up")
            }

            let circle = circleByIndex[i]
            let look = !circle.isEmpty || blockers.contains { $0.state == .look }
            let ticketReady = isTrackerReady(ticket)
            let state: BoardQueueState = ticketReady
                ? (current ? .ready : .wasReady)
                : (look ? .look : .waiting)

            cards.append(BoardQueueCard(
                key: ticket.key,
                title: ticket.title,
                priority: ticket.priority,
                createdAt: ticket.createdAt,
                url: validatedURL(ticket.url, sourceKind: sourceKind),
                state: state,
                blockers: blockers,
                circle: circle,
                done: ticket.dependsOn.count - blockers.count,
                holdsUp: holdsUpByKey[ticket.key] ?? []
            ))
        }

        let readyCards = cards.filter { $0.blockers.isEmpty }
        let waitingCards = cards.filter { !$0.blockers.isEmpty }
        return BoardQueueView(
            ready: readyCards,
            waiting: waitingCards,
            inProgress: count - cards.count
        )
    }

    // MARK: - Full Multi-Project Board

    /// Builds a complete board snapshot from project inputs.
    /// Runs in O(V + E + V·E/64) time.
    public static func build(
        projects: [BoardProjectInput],
        isOffline: Bool = false,
        now: Date = Date()
    ) -> BoardSnapshot {
        // 1. Collect all tickets across projects, keeping per-project priority+age order.
        var allTickets: [BoardTicketInput] = []
        var projectByTicketIndex: [Int] = []
        var projectNames: [String: String] = Dictionary(minimumCapacity: projects.count)

        for (pIndex, project) in projects.enumerated() {
            projectNames[project.id] = project.name
            let sorted = sortTickets(project.tickets)
            for ticket in sorted {
                allTickets.append(ticket)
                projectByTicketIndex.append(pIndex)
            }
        }

        let count = allTickets.count
        var indexByKey: [String: Int] = Dictionary(minimumCapacity: count)
        for (i, ticket) in allTickets.enumerated() {
            if indexByKey[ticket.key] == nil {
                indexByKey[ticket.key] = i
            }
        }

        // 2. Determine closed/done/cancelled status for each ticket.
        func isDone(_ ticket: BoardTicketInput) -> Bool {
            if let work = ticket.workState { return work == .done }
            if case .done = ticket.trackerState { return true }
            return false
        }

        func isCancelled(_ ticket: BoardTicketInput) -> Bool {
            if let work = ticket.workState { return work == .cancelled }
            if case .cancelled = ticket.trackerState { return true }
            return false
        }

        func isFinished(_ ticket: BoardTicketInput) -> Bool {
            isDone(ticket) || isCancelled(ticket)
        }

        func isStarted(_ ticket: BoardTicketInput) -> Bool {
            if let work = ticket.workState {
                return work != .done && work != .cancelled
            }
            if case .started = ticket.trackerState { return true }
            return false
        }

        // 3. Build direct dependency graph over open tickets.
        var waitsIndices = Array(repeating: [Int](), count: count)
        var waitsKeys = Array(repeating: [String](), count: count)
        var blocksIndices = Array(repeating: [Int](), count: count)
        var blocksKeys = Array(repeating: [String](), count: count)
        var unresolvedKeys = Array(repeating: [String](), count: count)
        var cancelledDepKeys = Array(repeating: [String](), count: count)
        var unknownDepKeys = Array(repeating: [String](), count: count)
        var doneDepCounts = Array(repeating: 0, count: count)

        for (i, ticket) in allTickets.enumerated() {
            if isFinished(ticket) { continue }
            var seenDep = Set<String>()
            for dep in ticket.dependsOn {
                guard seenDep.insert(dep.key).inserted else { continue }
                switch dep.state {
                case .closed:
                    doneDepCounts[i] += 1
                case .cancelled:
                    cancelledDepKeys[i].append(dep.key)
                case .unknown:
                    unknownDepKeys[i].append(dep.key)
                case .open:
                    if let targetIdx = indexByKey[dep.key] {
                        let target = allTickets[targetIdx]
                        if isDone(target) {
                            doneDepCounts[i] += 1
                        } else if isCancelled(target) {
                            cancelledDepKeys[i].append(dep.key)
                        } else {
                            waitsIndices[i].append(targetIdx)
                            waitsKeys[i].append(dep.key)
                            blocksIndices[targetIdx].append(i)
                            blocksKeys[targetIdx].append(ticket.key)
                        }
                    } else {
                        // Missing from known tickets: never ready.
                        unresolvedKeys[i].append(dep.key)
                    }
                }
            }
        }

        // 4. Tarjan's SCC over `waitsIndices` -> exact circles & condensation DAG in O(V + E).
        let scc = computeSCCs(count: count, adjacency: waitsIndices)
        let compCount = scc.components.count

        var circleByIndex = Array(repeating: [String](), count: count)
        var inCycle = Array(repeating: false, count: count)
        for members in scc.components {
            let hasCycle = members.count > 1 || (members.count == 1 && waitsIndices[members[0]].contains(members[0]))
            guard hasCycle else { continue }
            let orderedKeys = members.sorted().map { allTickets[$0].key }
            for member in members {
                circleByIndex[member] = orderedKeys
                inCycle[member] = true
            }
        }

        // 5. Compute transitive downstream reachability bitsets on condensation DAG in O(V·E / 64).
        // Tarjan produces SCCs in reverse topological order of `waitsIndices` (sinks first),
        // which is forward topological order of `blocksIndices`!
        // Let's build downstream bitsets: for edge u waits-for v (meaning v blocks u),
        // v reaches u and everything u reaches.
        // In Tarjan order, if u -> v in waitsIndices (u waits on v), comp(v) <= comp(u).
        // So processing components from compCount-1 down to 0 guarantees comp(u) is processed BEFORE comp(v)!
        let wordCount = max(1, (count + 63) / 64)
        var compDownstream = Array(repeating: Array(repeating: UInt64(0), count: wordCount), count: compCount)
        for c in (0..<compCount).reversed() {
            let members = scc.components[c]
            for u in members {
                compDownstream[c][u >> 6] |= (UInt64(1) << (u & 63))
                for blocked in blocksIndices[u] {
                    let bc = scc.componentOf[blocked]
                    if bc != c {
                        for w in 0..<wordCount {
                            compDownstream[c][w] |= compDownstream[bc][w]
                        }
                    }
                }
            }
        }

        var holdsUpCounts = Array(repeating: 0, count: count)
        for i in 0..<count {
            let c = scc.componentOf[i]
            var total = 0
            for w in 0..<wordCount {
                total += compDownstream[c][w].nonzeroBitCount
            }
            // Exclude self.
            holdsUpCounts[i] = max(0, total - 1)
        }

        // 6. Compute free status and memoized `stepsAhead` on condensation DAG in O(V + E).
        var isFree = Array(repeating: false, count: count)
        for i in 0..<count {
            isFree[i] = waitsIndices[i].isEmpty
                && unresolvedKeys[i].isEmpty
                && cancelledDepKeys[i].isEmpty
                && unknownDepKeys[i].isEmpty
                && !inCycle[i]
        }

        // `skip(need)`: already started or free (ready). Those don't add a blocked step.
        var isSkipped = Array(repeating: false, count: count)
        for i in 0..<count {
            isSkipped[i] = isStarted(allTickets[i]) || isFree[i]
        }

        // Process components in Tarjan order (0..<compCount): if u waits on v (u -> v),
        // comp(v) < comp(u), so comp(v) is already computed!
        var compSteps = Array(repeating: 0, count: compCount)
        for c in 0..<compCount {
            var best = 0
            for u in scc.components[c] {
                for v in waitsIndices[u] {
                    if isSkipped[v] { continue }
                    let vc = scc.componentOf[v]
                    if vc == c { continue }
                    best = max(best, compSteps[vc] + 1)
                }
            }
            compSteps[c] = best
        }

        // 7. Compute upstream root blockers (`heldUpBy`) via bitset on condensation DAG.
        // Only roots (tickets with no open waitsFor and no unresolved/cancelled/unknown deps) need bits.
        var compRoots = Array(repeating: Array(repeating: UInt64(0), count: wordCount), count: compCount)
        var isRootBlocker = Array(repeating: false, count: count)
        for i in 0..<count {
            if !isFinished(allTickets[i]) && waitsIndices[i].isEmpty && unresolvedKeys[i].isEmpty && cancelledDepKeys[i].isEmpty && unknownDepKeys[i].isEmpty {
                isRootBlocker[i] = true
            }
        }
        for c in 0..<compCount {
            for u in scc.components[c] {
                for v in waitsIndices[u] {
                    if isRootBlocker[v] {
                        compRoots[c][v >> 6] |= (UInt64(1) << (v & 63))
                    }
                    let vc = scc.componentOf[v]
                    if vc != c {
                        for w in 0..<wordCount {
                            compRoots[c][w] |= compRoots[vc][w]
                        }
                    }
                }
            }
        }

        func extractKeys(from bits: [UInt64], excluding selfIndex: Int) -> [String] {
            var result: [String] = []
            for w in 0..<bits.count {
                var word = bits[w]
                while word != 0 {
                    let tz = word.trailingZeroBitCount
                    let idx = (w << 6) + tz
                    if idx < count && idx != selfIndex {
                        result.append(allTickets[idx].key)
                    }
                    word &= word - 1
                }
            }
            return result
        }

        // 8. Build BoardCard per ticket.
        var projectOpenCards = Array(repeating: [BoardCard](), count: projects.count)
        var projectFinishedCards = Array(repeating: [BoardCard](), count: projects.count)
        var projectInProgress = Array(repeating: 0, count: projects.count)
        var cardsByID: [String: BoardCard] = Dictionary(minimumCapacity: count)

        for i in 0..<count {
            let ticket = allTickets[i]
            let pIdx = projectByTicketIndex[i]
            let project = projects[pIdx]
            let isCurrent = !isOffline && project.readingStatus == .live

            let blockedStep: Int = {
                if inCycle[i] { return 2 }
                var step = 0
                for v in waitsIndices[i] {
                    if isSkipped[v] { continue }
                    step = max(step, compSteps[scc.componentOf[v]] + 1)
                }
                return 1 + step
            }()

            let links = BoardLinks(
                waitsFor: waitsKeys[i],
                unresolved: unresolvedKeys[i],
                cancelledDeps: cancelledDepKeys[i],
                unknownDeps: unknownDepKeys[i],
                blocks: blocksKeys[i],
                holdsUpCount: holdsUpCounts[i],
                heldUpBy: extractKeys(from: compRoots[scc.componentOf[i]], excluding: i),
                circle: circleByIndex[i],
                blockedStep: isFree[i] ? 0 : blockedStep
            )

            let validated = validatedURL(ticket.url, sourceKind: project.sourceKind).flatMap(URL.init(string:))

            let card: BoardCard
            if let workState = ticket.workState {
                if workState != .done && workState != .cancelled {
                    projectInProgress[pIdx] += 1
                }
                let cardState: BoardCardState = switch workState {
                case .stuck: .stuck
                case .failed: .failed
                case .needsYou: .needsYou
                case .waiting: .waiting
                case .stopping: .stopping
                case .working: .working
                case .stopped: .stopped
                case .done: .done
                case .cancelled: .cancelled
                case .unknown: .unknown
                }
                let column: BoardColumn = if cardState.isFinished {
                    .finished
                } else if cardState.isTrouble {
                    .trouble
                } else if cardState == .stopped || cardState == .unknown {
                    .aside
                } else {
                    .underWay
                }
                card = BoardCard(
                    id: ticket.key,
                    projectId: ticket.projectId,
                    title: ticket.title,
                    priority: ticket.priority,
                    createdAt: ticket.createdAt,
                    url: validated,
                    state: cardState,
                    queueState: nil,
                    timeText: ticket.timeText,
                    reason: ticket.reason,
                    detail: ticket.detail.isEmpty ? ticket.reason : ticket.detail,
                    column: column,
                    holdsUpCount: holdsUpCounts[i],
                    doneDepCount: doneDepCounts[i],
                    blockers: [],
                    links: links,
                    isNew: false,
                    splitFrom: ticket.splitFrom,
                    isOld: false
                )
            } else {
                let isOld = !isCurrent
                let cardState: BoardCardState
                let queueState: BoardQueueState?
                let column: BoardColumn
                var reason = ticket.reason
                var timeText = ticket.timeText

                switch ticket.trackerState {
                case .done:
                    cardState = .done
                    queueState = nil
                    column = .finished
                case .cancelled:
                    cardState = .cancelled
                    queueState = nil
                    column = .finished
                case .started:
                    projectInProgress[pIdx] += 1
                    cardState = .working
                    queueState = nil
                    column = .underWay
                case .unknown(let rawName):
                    cardState = .unknown
                    queueState = nil
                    column = .aside
                    if reason.isEmpty {
                        let src = project.sourceName ?? trackerName(for: project.sourceKind)
                        reason = "\(src) says “\(rawName)”"
                    }
                case .unstarted:
                    if links.isFree {
                        cardState = isCurrent ? .ready : .wasReady
                        queueState = isCurrent ? .ready : .wasReady
                        column = .ready
                        if timeText.isEmpty {
                            if isOld, let asOf = project.readingAsOf {
                                timeText = "as of \(BoardFormatting.clock(asOf, now: now))"
                            } else {
                                let closedMax = ticket.dependsOn.compactMap { dep in
                                    indexByKey[dep.key].flatMap { allTickets[$0].closedAt }
                                }.max()
                                let since = max(ticket.createdAt, closedMax ?? ticket.createdAt)
                                timeText = "since \(BoardFormatting.clock(since, now: now))"
                            }
                        }
                    } else {
                        cardState = .blocked
                        queueState = links.needsLook ? .look : .waiting
                        column = .blocked(step: blockedStep)
                        if timeText.isEmpty {
                            let waitCreated = waitsIndices[i].map { allTickets[$0].createdAt }.min()
                            let since = max(ticket.createdAt, links.unresolved.isEmpty ? (waitCreated ?? ticket.createdAt) : ticket.createdAt)
                            timeText = "for \(BoardFormatting.duration(max(0, now.timeIntervalSince(since))))"
                        }
                    }
                }

                let blockers = buildBlockers(
                    for: ticket,
                    indexByKey: indexByKey,
                    allTickets: allTickets,
                    isStarted: isStarted,
                    isFree: isFree,
                    isCurrent: isCurrent
                )

                card = BoardCard(
                    id: ticket.key,
                    projectId: ticket.projectId,
                    title: ticket.title,
                    priority: ticket.priority,
                    createdAt: ticket.createdAt,
                    url: validated,
                    state: cardState,
                    queueState: queueState,
                    timeText: timeText,
                    reason: reason,
                    detail: ticket.detail.isEmpty ? reason : ticket.detail,
                    column: column,
                    holdsUpCount: holdsUpCounts[i],
                    doneDepCount: doneDepCounts[i],
                    blockers: blockers,
                    links: links,
                    isNew: ticket.isNew && !cardState.isFinished,
                    splitFrom: ticket.splitFrom,
                    isOld: isOld && !cardState.isFinished
                )
            }

            cardsByID[card.id] = card
            if card.state.isFinished {
                projectFinishedCards[pIdx].append(card)
            } else {
                projectOpenCards[pIdx].append(card)
            }
        }

        // 9. Sort cards within each project:
        //    - Trouble & Under Way: state urgency first, then holdsUpCount desc, then priority, then age
        //    - Ready & Blocked: priority first, then age (oldest first)
        var builtProjects: [BoardProject] = []
        builtProjects.reserveCapacity(projects.count)
        var readingOrder: [String] = []
        readingOrder.reserveCapacity(count)

        for (pIdx, project) in projects.enumerated() {
            let sortedOpen = sortProjectOpenCards(projectOpenCards[pIdx])
            let sortedFinished = projectFinishedCards[pIdx]

            // Deduplicate circles within this project in card order.
            var seenCircleNodes = Set<String>()
            var projectCircles: [[String]] = []
            for card in sortedOpen {
                let circle = card.links.circle
                guard !circle.isEmpty, seenCircleNodes.isDisjoint(with: circle) else { continue }
                seenCircleNodes.formUnion(circle)
                projectCircles.append(circle)
            }

            let biggestHoldUp = sortedOpen
                .filter { $0.links.waitsFor.isEmpty && $0.holdsUpCount > 1 }
                .max { lhs, rhs in
                    if lhs.holdsUpCount != rhs.holdsUpCount {
                        return lhs.holdsUpCount < rhs.holdsUpCount
                    }
                    return lhs.id > rhs.id
                }

            let built = BoardProject(
                id: project.id,
                name: project.name,
                sourceName: project.sourceName,
                sourceURL: project.sourceURL.flatMap(URL.init(string:)),
                readingStatus: project.readingStatus,
                readingAsOf: project.readingAsOf,
                retryFailedAt: project.retryFailedAt,
                startNowAllowed: project.startNowAllowed,
                cards: sortedOpen,
                finished: sortedFinished,
                circles: projectCircles,
                biggestHoldUp: biggestHoldUp,
                inProgressCount: projectInProgress[pIdx]
            )
            builtProjects.append(built)

            for col in 0..<5 {
                readingOrder.append(contentsOf: built.cards(inColumn: col).map(\.id))
            }
            readingOrder.append(contentsOf: built.aside.map(\.id))
        }

        return BoardSnapshot(
            projects: builtProjects,
            cardsByID: cardsByID,
            projectNames: projectNames,
            readingOrder: readingOrder,
            isOffline: isOffline
        )
    }

    // MARK: - Relation Wording

    /// Compact dependency wording for cards on the Mac board:
    /// "Waits for TK-101, BC-201 in Beacon, EXT-7 (not found)" or "In a circle with TK-102".
    public static func waitsWords(for card: BoardCard, in snapshot: BoardSnapshot) -> String {
        if !card.links.circle.isEmpty {
            let others = card.links.circle.filter { $0 != card.id }
            if let first = others.first {
                return "In a circle with \(first)"
            }
            return "Waits for itself"
        }
        var parts: [String] = []
        for id in card.links.waitsFor {
            if let other = snapshot.cardsByID[id], other.projectId != card.projectId,
               let projName = snapshot.projectNames[other.projectId]
            {
                parts.append("\(id) in \(projName)")
            } else {
                parts.append(id)
            }
        }
        for id in card.links.cancelledDeps {
            parts.append("\(id), cancelled")
        }
        for id in card.links.unknownDeps {
            parts.append("\(id), state unknown")
        }
        for id in card.links.unresolved {
            parts.append("\(id), not found")
        }
        return parts.isEmpty ? "" : "Waits for " + parts.joined(separator: ", ")
    }

    /// Plain sentence dependency wording for list and iPhone views:
    /// "Waits for TK-101. Holds up 2 tickets."
    public static func sentenceRelations(for card: BoardCard, in snapshot: BoardSnapshot) -> String? {
        var sentences: [String] = []
        if !card.links.circle.isEmpty {
            let others = card.links.circle.filter { $0 != card.id }
            if others.isEmpty {
                sentences.append("Waits for itself.")
            } else {
                sentences.append("In a circle with \(BoardFormatting.list(others)).")
            }
        } else {
            let waitNames = card.links.waitsFor.map { id -> String in
                if let other = snapshot.cardsByID[id], other.projectId != card.projectId,
                   let projName = snapshot.projectNames[other.projectId]
                {
                    return "\(id) in \(projName)"
                }
                return id
            }
                + card.links.cancelledDeps.map { "\($0), which was cancelled" }
                + card.links.unknownDeps.map { "\($0), whose state is unknown" }
                + card.links.unresolved.map { "\($0), which was not found" }

            if !waitNames.isEmpty {
                sentences.append("Waits for \(BoardFormatting.list(waitNames)).")
            }
        }
        if card.holdsUpCount > 0 {
            let noun = card.holdsUpCount == 1 ? "ticket" : "tickets"
            sentences.append("Holds up \(card.holdsUpCount) \(noun).")
        }
        return sentences.isEmpty ? nil : sentences.joined(separator: " ")
    }

    // MARK: - Private Helpers

    private static func sortProjectOpenCards(_ cards: [BoardCard]) -> [BoardCard] {
        cards.enumerated()
            .sorted { lhs, rhs in
                let a = lhs.element
                let b = rhs.element
                let colA = a.column.gridIndex ?? 5
                let colB = b.column.gridIndex ?? 5
                if colA != colB { return colA < colB }

                // Within Trouble (0) and Under Way (1): state urgency first, then holdsUp desc.
                if colA < 2 {
                    if a.state.displayRank != b.state.displayRank {
                        return a.state.displayRank < b.state.displayRank
                    }
                    if a.holdsUpCount != b.holdsUpCount {
                        return a.holdsUpCount > b.holdsUpCount
                    }
                }
                // Priority first, then oldest first, then stable order.
                if a.priority.sortRank != b.priority.sortRank {
                    return a.priority.sortRank < b.priority.sortRank
                }
                if a.createdAt != b.createdAt {
                    return a.createdAt < b.createdAt
                }
                return lhs.offset < rhs.offset
            }
            .map(\.element)
    }

    private static func buildBlockers(
        for ticket: BoardTicketInput,
        indexByKey: [String: Int],
        allTickets: [BoardTicketInput],
        isStarted: (BoardTicketInput) -> Bool,
        isFree: [Bool],
        isCurrent: Bool
    ) -> [BoardBlocker] {
        var seen = Set<String>()
        return ticket.dependsOn.compactMap { dep in
            guard dep.state != .closed, seen.insert(dep.key).inserted else { return nil }
            let targetIdx = indexByKey[dep.key]
            let target = targetIdx.map { allTickets[$0] }
            if let target, target.workState == .done || target.trackerState == .done {
                return nil
            }
            let working = target.map(isStarted) ?? false
            let shown = target != nil && !working
            let title = target?.title

            if dep.state == .cancelled || target?.workState == .cancelled || target?.trackerState == .cancelled {
                return BoardBlocker(
                    key: dep.key,
                    title: title,
                    shown: shown,
                    state: .look,
                    says: "Cancelled, so it was never done. Somebody should look."
                )
            }
            if dep.state == .unknown {
                return BoardBlocker(
                    key: dep.key,
                    title: title,
                    shown: shown,
                    state: .look,
                    says: "Its state is unknown. Somebody should look."
                )
            }
            if working {
                return BoardBlocker(key: dep.key, title: title, shown: shown, state: .working, says: "In progress")
            }
            guard let targetIdx else {
                return BoardBlocker(key: dep.key, title: nil, shown: false, state: .waiting, says: "Open")
            }
            if !isFree[targetIdx] {
                return BoardBlocker(key: dep.key, title: title, shown: shown, state: .waiting, says: "Waits for others itself")
            }
            return isCurrent
                ? BoardBlocker(key: dep.key, title: title, shown: shown, state: .ready, says: "Ready to pick up")
                : BoardBlocker(key: dep.key, title: title, shown: shown, state: .wasReady, says: "Was ready to pick up")
        }
    }

    private struct SCCResult {
        /// Strongly connected components in reverse topological order (sinks first).
        let components: [[Int]]
        let componentOf: [Int]
    }

    /// Iterative Tarjan's Strongly Connected Components in O(V + E), safe for deep graphs (no stack overflow).
    private static func computeSCCs(count: Int, adjacency: [[Int]]) -> SCCResult {
        var index = 0
        var disc = Array(repeating: -1, count: count)
        var low = Array(repeating: 0, count: count)
        var onStack = Array(repeating: false, count: count)
        var tarjanStack: [Int] = []
        tarjanStack.reserveCapacity(count)

        var components: [[Int]] = []
        var componentOf = Array(repeating: -1, count: count)

        // Iterative DFS call frame: (node, nextEdgeIndex)
        var callStack: [(node: Int, edge: Int)] = []
        callStack.reserveCapacity(count)

        for start in 0..<count where disc[start] == -1 {
            disc[start] = index
            low[start] = index
            index += 1
            tarjanStack.append(start)
            onStack[start] = true
            callStack.append((start, 0))

            while !callStack.isEmpty {
                let topIdx = callStack.count - 1
                let u = callStack[topIdx].node
                let e = callStack[topIdx].edge

                if e < adjacency[u].count {
                    callStack[topIdx].edge = e + 1
                    let v = adjacency[u][e]
                    if disc[v] == -1 {
                        disc[v] = index
                        low[v] = index
                        index += 1
                        tarjanStack.append(v)
                        onStack[v] = true
                        callStack.append((v, 0))
                    } else if onStack[v] {
                        low[u] = min(low[u], disc[v])
                    }
                } else {
                    callStack.removeLast()
                    if let parentIdx = callStack.indices.last {
                        let parent = callStack[parentIdx].node
                        low[parent] = min(low[parent], low[u])
                    }
                    if low[u] == disc[u] {
                        let compId = components.count
                        var members: [Int] = []
                        while let w = tarjanStack.popLast() {
                            onStack[w] = false
                            componentOf[w] = compId
                            members.append(w)
                            if w == u { break }
                        }
                        components.append(members)
                    }
                }
            }
        }

        return SCCResult(components: components, componentOf: componentOf)
    }
}

/// Plain text formatting helpers for timestamps, durations, and lists.
public enum BoardFormatting {
    private static let utcCalendar: Calendar = {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt
        return cal
    }()

    public static func duration(_ seconds: TimeInterval) -> String {
        let minutes = max(0, Int(seconds / 60))
        let hours = minutes / 60
        if minutes < 1 { return "under 1 min" }
        if minutes < 60 { return "\(minutes) min" }
        if hours >= 10 && hours < 24 { return "\(hours) h" }
        if hours < 24 {
            let rem = minutes % 60
            return rem == 0 ? "\(hours) h" : "\(hours) h \(rem) min"
        }
        return "\(hours / 24) d"
    }

    /// Formats clock time in UTC ("09:18" if same UTC day as `now`, otherwise "12 Jan").
    public static func clock(_ date: Date, now: Date) -> String {
        let dComps = utcCalendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        let nComps = utcCalendar.dateComponents([.year, .month, .day], from: now)
        if dComps.year == nComps.year && dComps.month == nComps.month && dComps.day == nComps.day {
            let h = dComps.hour ?? 0
            let m = dComps.minute ?? 0
            return String(format: "%02d:%02d", h, m)
        }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        let monthIndex = max(0, min(11, (dComps.month ?? 1) - 1))
        return "\(dComps.day ?? 1) \(months[monthIndex])"
    }

    public static func list(_ items: [String]) -> String {
        switch items.count {
        case 0: ""
        case 1: items[0]
        case 2: "\(items[0]) and \(items[1])"
        default: items.dropLast().joined(separator: ", ") + ", and " + (items.last ?? "")
        }
    }
}
