import Foundation

/// Neutral sample datasets for demos, previews, and performance benchmarks.
public enum BoardSampleData {
    public static let referenceNow = Date(timeIntervalSince1970: 1_770_000_000)

    /// Small multi-project board exercising every state: trouble, under way, ready, blocked steps 1 & 2,
    /// cross-project dependency, missing/unknown dependency, cycle, aside, finished, and stale reading.
    public static func sampleProjects(now: Date = referenceNow) -> [BoardProjectInput] {
        func ago(_ minutes: Double) -> Date { now.addingTimeInterval(-minutes * 60) }

        let harbor = BoardProjectInput(
            id: "harbor",
            name: "Harbor",
            sourceKind: "linear",
            sourceName: "Linear",
            sourceURL: "https://linear.app/example/team/HB",
            readingStatus: .live,
            readingAsOf: ago(2),
            startNowAllowed: true,
            tickets: [
                BoardTicketInput(
                    key: "HB-101",
                    projectId: "harbor",
                    title: "Fix retry loop in webhook dispatcher",
                    url: "https://linear.app/example/issue/HB-101",
                    trackerState: .started,
                    priority: .urgent,
                    createdAt: ago(420),
                    workState: .stuck,
                    timeText: "for 1 h 15 min",
                    reason: "No progress on test run"
                ),
                BoardTicketInput(
                    key: "HB-102",
                    projectId: "harbor",
                    title: "Approve migration for audit table index",
                    url: "https://linear.app/example/issue/HB-102",
                    trackerState: .started,
                    priority: .high,
                    createdAt: ago(300),
                    workState: .needsYou,
                    timeText: "for 38 min",
                    reason: "Approve to ship"
                ),
                BoardTicketInput(
                    key: "HB-103",
                    projectId: "harbor",
                    title: "Stream CSV exports in chunks",
                    url: "https://linear.app/example/issue/HB-103",
                    trackerState: .started,
                    priority: .high,
                    createdAt: ago(240),
                    workState: .working,
                    timeText: "for 22 min"
                ),
                BoardTicketInput(
                    key: "HB-104",
                    projectId: "harbor",
                    title: "Add keyboard shortcut for queue search",
                    url: "https://linear.app/example/issue/HB-104",
                    trackerState: .unstarted,
                    priority: .urgent,
                    createdAt: ago(180),
                    dependsOn: [BoardDependency(key: "HB-99", state: .closed)]
                ),
                BoardTicketInput(
                    key: "HB-105",
                    projectId: "harbor",
                    title: "Cache project summary counts",
                    url: "https://linear.app/example/issue/HB-105",
                    trackerState: .unstarted,
                    priority: .medium,
                    createdAt: ago(160),
                    isNew: true
                ),
                BoardTicketInput(
                    key: "HB-106",
                    projectId: "harbor",
                    title: "Notify owners when export finishes",
                    url: "https://linear.app/example/issue/HB-106",
                    trackerState: .unstarted,
                    priority: .high,
                    createdAt: ago(140),
                    dependsOn: [
                        BoardDependency(key: "HB-103", state: .open),
                        BoardDependency(key: "HB-104", state: .open),
                    ]
                ),
                BoardTicketInput(
                    key: "HB-107",
                    projectId: "harbor",
                    title: "Add retention cleanup for old exports",
                    url: "https://linear.app/example/issue/HB-107",
                    trackerState: .unstarted,
                    priority: .medium,
                    createdAt: ago(120),
                    dependsOn: [BoardDependency(key: "HB-106", state: .open)]
                ),
                BoardTicketInput(
                    key: "HB-108",
                    projectId: "harbor",
                    title: "Sync permissions with external directory",
                    url: "https://linear.app/example/issue/HB-108",
                    trackerState: .unstarted,
                    priority: .low,
                    createdAt: ago(100),
                    dependsOn: [BoardDependency(key: "EXT-404", state: .open)]
                ),
                BoardTicketInput(
                    key: "HB-109",
                    projectId: "harbor",
                    title: "Migrate session cookie format",
                    url: "https://linear.app/example/issue/HB-109",
                    trackerState: .unstarted,
                    priority: .medium,
                    createdAt: ago(90),
                    dependsOn: [BoardDependency(key: "HB-110", state: .open)]
                ),
                BoardTicketInput(
                    key: "HB-110",
                    projectId: "harbor",
                    title: "Drop legacy session reader",
                    url: "https://linear.app/example/issue/HB-110",
                    trackerState: .unstarted,
                    priority: .medium,
                    createdAt: ago(85),
                    dependsOn: [BoardDependency(key: "HB-109", state: .open)]
                ),
                BoardTicketInput(
                    key: "HB-111",
                    projectId: "harbor",
                    title: "Investigate custom tracker label",
                    url: "https://linear.app/example/issue/HB-111",
                    trackerState: .unknown("Needs Spec"),
                    priority: .low,
                    createdAt: ago(70)
                ),
                BoardTicketInput(
                    key: "HB-99",
                    projectId: "harbor",
                    title: "Add pagination to history endpoint",
                    url: "https://linear.app/example/issue/HB-99",
                    trackerState: .done,
                    priority: .medium,
                    createdAt: ago(900),
                    workState: .done,
                    closedAt: ago(200)
                ),
            ]
        )

        let beacon = BoardProjectInput(
            id: "beacon",
            name: "Beacon",
            sourceKind: "linear",
            sourceName: "Linear",
            sourceURL: "https://linear.app/example/team/BC",
            readingStatus: .unreachable,
            readingAsOf: ago(45),
            startNowAllowed: false,
            tickets: [
                BoardTicketInput(
                    key: "BC-201",
                    projectId: "beacon",
                    title: "Refresh webhook signing key",
                    url: "https://linear.app/example/issue/BC-201",
                    trackerState: .unstarted,
                    priority: .high,
                    createdAt: ago(200)
                ),
                BoardTicketInput(
                    key: "BC-202",
                    projectId: "beacon",
                    title: "Verify signature on incoming callbacks",
                    url: "https://linear.app/example/issue/BC-202",
                    trackerState: .unstarted,
                    priority: .medium,
                    createdAt: ago(150),
                    dependsOn: [
                        BoardDependency(key: "BC-201", state: .open),
                        BoardDependency(key: "HB-101", state: .open),
                    ]
                ),
            ]
        )

        return [harbor, beacon]
    }

    /// Deterministic benchmark dataset: `ticketCount` tickets (default 500) with `dependencyCount`
    /// dependencies (default 1,500) spread across all five columns, including DAG layers and a small circle.
    public static func stressDataset(
        ticketCount: Int = 500,
        dependencyCount: Int = 1_500,
        now: Date = referenceNow
    ) -> [BoardProjectInput] {
        // Partition tickets into realistic buckets:
        // 0..<25: trouble (stuck / failed / needsYou)
        // 25..<75: under way (working / waiting)
        // 75..<150: ready (no open deps)
        // 150..<320: blocked step 1 (depend on 0..<150)
        // 320..<500: blocked step 2+ (depend on 150..<i, plus 3-node circle at the end)
        let priorities: [BoardPriority] = [.urgent, .high, .medium, .low, .none]
        var depsByTicket = Array(repeating: [BoardDependency](), count: ticketCount)
        var usedPairs = Set<Int>()
        var addedDeps = 0

        func addDep(from target: Int, to prereq: Int) {
            guard target >= 0, target < ticketCount, prereq >= 0, prereq < ticketCount else { return }
            let pairKey = target * ticketCount + prereq
            guard usedPairs.insert(pairKey).inserted else { return }
            depsByTicket[target].append(BoardDependency(key: "TK-\(prereq + 1)", state: .open))
            addedDeps += 1
        }

        // Seed 3-ticket cycle at the end (if enough tickets)
        if ticketCount >= 400 {
            addDep(from: ticketCount - 3, to: ticketCount - 2)
            addDep(from: ticketCount - 2, to: ticketCount - 1)
            addDep(from: ticketCount - 1, to: ticketCount - 3)
        }

        // Deterministic LCG for reproducible edges across runs.
        var rng: UInt64 = 0x5EED_CAFE_1234_5678
        func nextInt(_ upper: Int) -> Int {
            rng = rng &* 6364136223846793005 &+ 1442695040888963407
            return Int((rng >> 33) % UInt64(max(1, upper)))
        }

        let readyEnd = min(ticketCount, max(1, (ticketCount * 30) / 100))
        let step1End = min(ticketCount, max(readyEnd + 1, (ticketCount * 64) / 100))

        // Ensure every blocked ticket in step1 and step2+ gets at least one prerequisite first.
        if readyEnd < ticketCount {
            for i in readyEnd..<min(step1End, ticketCount) where addedDeps < dependencyCount {
                addDep(from: i, to: nextInt(readyEnd))
            }
            for i in step1End..<ticketCount where addedDeps < dependencyCount {
                let prereq = readyEnd + nextInt(max(1, i - readyEnd))
                addDep(from: i, to: prereq)
            }
        }

        // Fill remaining dependencies up to exact `dependencyCount`.
        var guardCounter = 0
        while addedDeps < dependencyCount && guardCounter < dependencyCount * 20 {
            guardCounter += 1
            let target = readyEnd + nextInt(max(1, ticketCount - readyEnd))
            let prereq: Int
            if target < step1End {
                prereq = nextInt(readyEnd)
            } else {
                prereq = nextInt(target)
            }
            addDep(from: target, to: prereq)
        }

        var tickets: [BoardTicketInput] = []
        tickets.reserveCapacity(ticketCount)
        let troubleEnd = min(ticketCount, max(1, ticketCount / 20))
        let underWayEnd = min(ticketCount, max(troubleEnd, (ticketCount * 15) / 100))

        for i in 0..<ticketCount {
            let priority = priorities[i % priorities.count]
            let createdAt = now.addingTimeInterval(-Double((ticketCount - i) * 600))
            let key = "TK-\(i + 1)"

            let workState: BoardWorkState?
            let trackerState: BoardTicketTrackerState
            let timeText: String
            let reason: String

            if i < troubleEnd {
                let troubleStates: [BoardWorkState] = [.stuck, .failed, .needsYou]
                workState = troubleStates[i % troubleStates.count]
                trackerState = .started
                timeText = "for \(15 + i * 3) min"
                reason = workState == .needsYou ? "Approve to ship" : "Check failed"
            } else if i < underWayEnd {
                workState = (i % 3 == 0) ? .waiting : .working
                trackerState = .started
                timeText = "for \(5 + i) min"
                reason = workState == .waiting ? "Waiting for a free run" : ""
            } else {
                workState = nil
                trackerState = .unstarted
                timeText = ""
                reason = ""
            }

            tickets.append(BoardTicketInput(
                key: key,
                projectId: "stress",
                title: "Benchmark task \(i + 1) across queue pipeline",
                url: "https://linear.app/example/issue/\(key)",
                trackerState: trackerState,
                priority: priority,
                createdAt: createdAt,
                dependsOn: depsByTicket[i],
                workState: workState,
                timeText: timeText,
                reason: reason
            ))
        }

        return [
            BoardProjectInput(
                id: "stress",
                name: "Stress Board",
                sourceKind: "linear",
                sourceName: "Linear",
                readingStatus: .live,
                readingAsOf: now,
                startNowAllowed: true,
                tickets: tickets
            ),
        ]
    }
}
