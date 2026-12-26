import Foundation

/// Ticket priority from highest urgency to lowest. Tickets without priority always come last.
public enum BoardPriority: String, Sendable, Codable, CaseIterable, Comparable {
    case urgent
    case high
    case medium
    case low
    case none

    /// Sort rank: urgent (1) through low (4), none (5) last.
    public var sortRank: Int {
        switch self {
        case .urgent: 1
        case .high: 2
        case .medium: 3
        case .low: 4
        case .none: 5
        }
    }

    public var label: String {
        switch self {
        case .urgent: "Urgent"
        case .high: "High"
        case .medium: "Medium"
        case .low: "Low"
        case .none: "No priority"
        }
    }

    public static func < (lhs: BoardPriority, rhs: BoardPriority) -> Bool {
        lhs.sortRank < rhs.sortRank
    }
}

/// The state of a dependency as reported by a ticket tracker.
public enum BoardDependencyState: String, Sendable, Codable, Hashable {
    case open
    case closed
    case cancelled
    case unknown
}

/// One prerequisite a ticket depends on.
public struct BoardDependency: Sendable, Codable, Hashable {
    public let key: String
    public let state: BoardDependencyState

    public init(key: String, state: BoardDependencyState = .open) {
        self.key = key
        self.state = state
    }
}

/// The state of a ticket in the external ticket tracker.
public enum BoardTicketTrackerState: Sendable, Hashable {
    case unstarted
    case started
    case done
    case cancelled
    case unknown(String)
}

/// The live state of work that the factory has already started for a ticket.
public enum BoardWorkState: String, Sendable, Codable, Hashable, CaseIterable {
    case stuck
    case failed
    case needsYou
    case waiting
    case stopping
    case working
    case stopped
    case done
    case cancelled
    case unknown
}

/// Freshness of the tracker reading for a project.
public enum BoardReadingStatus: Sendable, Hashable {
    case none
    case live
    case cached
    case unreachable
    case checking
}

/// Plain input for a single ticket. Independent of any network or model package.
public struct BoardTicketInput: Sendable, Hashable {
    public let key: String
    public let projectId: String
    public let title: String
    public let url: String?
    public let trackerState: BoardTicketTrackerState
    public let priority: BoardPriority
    public let createdAt: Date
    public let dependsOn: [BoardDependency]
    /// Non-nil when the factory has an item for this ticket.
    public let workState: BoardWorkState?
    public let timeText: String
    public let reason: String
    public let detail: String
    public let isNew: Bool
    public let splitFrom: String?
    public let closedAt: Date?

    public init(
        key: String,
        projectId: String = "default",
        title: String,
        url: String? = nil,
        trackerState: BoardTicketTrackerState = .unstarted,
        priority: BoardPriority = .none,
        createdAt: Date = Date(timeIntervalSince1970: 0),
        dependsOn: [BoardDependency] = [],
        workState: BoardWorkState? = nil,
        timeText: String = "",
        reason: String = "",
        detail: String = "",
        isNew: Bool = false,
        splitFrom: String? = nil,
        closedAt: Date? = nil
    ) {
        self.key = key
        self.projectId = projectId
        self.title = title
        self.url = url
        self.trackerState = trackerState
        self.priority = priority
        self.createdAt = createdAt
        self.dependsOn = dependsOn
        self.workState = workState
        self.timeText = timeText
        self.reason = reason
        self.detail = detail
        self.isNew = isNew
        self.splitFrom = splitFrom
        self.closedAt = closedAt
    }
}

/// Plain input for one project's slice of the board.
public struct BoardProjectInput: Sendable, Hashable {
    public let id: String
    public let name: String
    public let sourceKind: String
    public let sourceName: String?
    public let sourceURL: String?
    public let readingStatus: BoardReadingStatus
    public let readingAsOf: Date?
    public let retryFailedAt: Date?
    public let startNowAllowed: Bool
    public let tickets: [BoardTicketInput]

    public init(
        id: String,
        name: String,
        sourceKind: String = "linear",
        sourceName: String? = nil,
        sourceURL: String? = nil,
        readingStatus: BoardReadingStatus = .live,
        readingAsOf: Date? = nil,
        retryFailedAt: Date? = nil,
        startNowAllowed: Bool = true,
        tickets: [BoardTicketInput]
    ) {
        self.id = id
        self.name = name
        self.sourceKind = sourceKind
        self.sourceName = sourceName
        self.sourceURL = sourceURL
        self.readingStatus = readingStatus
        self.readingAsOf = readingAsOf
        self.retryFailedAt = retryFailedAt
        self.startNowAllowed = startNowAllowed
        self.tickets = tickets
    }
}

/// Semantic tint category for a card, matching the board tint rules.
public enum BoardTintKind: String, Sendable, CaseIterable, Hashable {
    case stuck
    case failed
    case needsYou
    case waiting
    case working
    case ready
    case quiet
}

/// Visual and semantic state of a card on the board. Ordered with trouble first.
public enum BoardCardState: String, Sendable, CaseIterable, Hashable {
    case stuck
    case failed
    case needsYou
    case waiting
    case stopping
    case working
    case stopped
    case ready
    case wasReady
    case blocked
    case unknown
    case done
    case cancelled

    public var word: String {
        switch self {
        case .stuck: "Stuck"
        case .failed: "Failed"
        case .needsYou: "Needs you"
        case .waiting: "Waiting"
        case .stopping: "Stopping"
        case .working: "Working"
        case .stopped: "Stopped"
        case .ready: "Ready"
        case .wasReady: "Was ready"
        case .blocked: "Blocked"
        case .unknown: "State unknown"
        case .done: "Done"
        case .cancelled: "Cancelled"
        }
    }

    public var symbolName: String {
        switch self {
        case .stuck: "exclamationmark.triangle.fill"
        case .failed: "xmark.circle.fill"
        case .needsYou: "diamond.fill"
        case .waiting: "clock"
        case .stopping: "stop.circle"
        case .working: "circle.fill"
        case .stopped: "square.fill"
        case .ready, .wasReady: "circle"
        case .blocked: "nosign"
        case .unknown: "questionmark.circle"
        case .done: "checkmark.circle.fill"
        case .cancelled: "minus.circle"
        }
    }

    public var tint: BoardTintKind {
        switch self {
        case .stuck: .stuck
        case .failed: .failed
        case .needsYou: .needsYou
        case .waiting, .stopping: .waiting
        case .working: .working
        case .ready, .wasReady: .ready
        case .stopped, .blocked, .unknown, .done, .cancelled: .quiet
        }
    }

    public var isTrouble: Bool {
        self == .stuck || self == .failed || self == .needsYou
    }

    public var isFinished: Bool {
        self == .done || self == .cancelled
    }

    public var displayRank: Int {
        switch self {
        case .stuck: 0
        case .failed: 1
        case .needsYou: 2
        case .waiting: 3
        case .stopping: 4
        case .working: 5
        case .stopped: 6
        case .ready: 7
        case .wasReady: 8
        case .blocked: 9
        case .unknown: 10
        case .done: 11
        case .cancelled: 12
        }
    }
}

/// Queue readiness classification matching the web queue rules.
public enum BoardQueueState: String, Sendable, Codable, Hashable {
    case ready
    case wasReady = "was_ready"
    case waiting
    case look
}

/// Blocker classification matching the web queue rules.
public enum BoardBlockerState: String, Sendable, Codable, Hashable {
    case ready
    case wasReady = "was_ready"
    case waiting
    case look
    case working
}

/// One unfinished prerequisite of a waiting ticket.
public struct BoardBlocker: Sendable, Hashable {
    public let key: String
    public let title: String?
    /// True when the blocker has its own card in the unstarted queue.
    public let shown: Bool
    public let state: BoardBlockerState
    public let says: String

    public init(key: String, title: String?, shown: Bool, state: BoardBlockerState, says: String) {
        self.key = key
        self.title = title
        self.shown = shown
        self.state = state
        self.says = says
    }
}

/// Column placement on the five-column board.
public enum BoardColumn: Hashable, Sendable {
    case trouble
    case underWay
    case ready
    case blocked(step: Int)
    /// Neither moves nor waits in the queue: stopped work and unknown tracker states.
    case aside
    case finished

    /// Column index 0...4 on the drawn board, or nil for aside/finished groups.
    public var gridIndex: Int? {
        switch self {
        case .trouble: 0
        case .underWay: 1
        case .ready: 2
        case .blocked(let step): step <= 1 ? 3 : 4
        case .aside, .finished: nil
        }
    }

    public static let titles = [
        "Needs a look",
        "Under way",
        "Ready",
        "Blocked, step 1",
        "Blocked, step 2 and later",
    ]
}

/// State groups used by the list view (iPhone, and Mac when narrow or at large text sizes).
public enum BoardListGroup: String, Sendable, CaseIterable, Hashable {
    case needsALook
    case underWay
    case ready
    case blocked
    case unknown
    case stopped
    case finished

    public init(state: BoardCardState) {
        switch state {
        case .stuck, .failed, .needsYou: self = .needsALook
        case .waiting, .stopping, .working: self = .underWay
        case .ready, .wasReady: self = .ready
        case .blocked: self = .blocked
        case .unknown: self = .unknown
        case .stopped: self = .stopped
        case .done, .cancelled: self = .finished
        }
    }

    public var title: String {
        switch self {
        case .needsALook: "Needs a look"
        case .underWay: "Under way"
        case .ready: "Ready"
        case .blocked: "Blocked"
        case .unknown: "State unknown"
        case .stopped: "Stopped"
        case .finished: "Finished"
        }
    }
}

/// Dependency summary for a single ticket.
public struct BoardLinks: Sendable, Hashable {
    /// Direct known open dependencies.
    public let waitsFor: [String]
    /// Dependencies whose target is missing from known tickets (always block).
    public let unresolved: [String]
    /// Dependencies whose state is cancelled (never ready; need a look).
    public let cancelledDeps: [String]
    /// Dependencies whose state is unknown (never ready; need a look).
    public let unknownDeps: [String]
    /// Known open tickets that directly wait for this one.
    public let blocks: [String]
    /// Total distinct open tickets that depend on this one, directly or transitively (excluding self).
    public let holdsUpCount: Int
    /// Open root blockers upstream that wait for nothing themselves.
    public let heldUpBy: [String]
    /// Strongly connected component when this ticket is in a dependency cycle, in ticket order. Empty otherwise.
    public let circle: [String]
    /// Number of blocked steps ahead of this ticket (0 if free or waits only on started/ready work).
    public let blockedStep: Int

    /// True only when nothing it depends on is open, unresolved, cancelled, unknown, or in a circle.
    public var isFree: Bool {
        waitsFor.isEmpty && unresolved.isEmpty && cancelledDeps.isEmpty && unknownDeps.isEmpty && circle.isEmpty
    }

    /// True when a human must inspect this ticket's dependencies (cycle, cancelled, or unknown dependency).
    public var needsLook: Bool {
        !circle.isEmpty || !cancelledDeps.isEmpty || !unknownDeps.isEmpty
    }

    public init(
        waitsFor: [String],
        unresolved: [String],
        cancelledDeps: [String],
        unknownDeps: [String],
        blocks: [String],
        holdsUpCount: Int,
        heldUpBy: [String],
        circle: [String],
        blockedStep: Int
    ) {
        self.waitsFor = waitsFor
        self.unresolved = unresolved
        self.cancelledDeps = cancelledDeps
        self.unknownDeps = unknownDeps
        self.blocks = blocks
        self.holdsUpCount = holdsUpCount
        self.heldUpBy = heldUpBy
        self.circle = circle
        self.blockedStep = blockedStep
    }
}

/// Computed card ready for display in either the column graph or the list view.
public struct BoardCard: Sendable, Identifiable, Hashable {
    public let id: String
    public let projectId: String
    public let title: String
    public let priority: BoardPriority
    public let createdAt: Date
    public let url: URL?
    public let state: BoardCardState
    public let queueState: BoardQueueState?
    public let timeText: String
    public let reason: String
    public let detail: String
    public let column: BoardColumn
    public let holdsUpCount: Int
    public let doneDepCount: Int
    public let blockers: [BoardBlocker]
    public let links: BoardLinks
    public let isNew: Bool
    public let splitFrom: String?
    public let isOld: Bool
    /// True when this card waits for at least one other blocked ticket (or is in a circle).
    public var isFurtherBack: Bool {
        if case .blocked(let step) = column { return step >= 2 }
        return false
    }

    public init(
        id: String,
        projectId: String,
        title: String,
        priority: BoardPriority,
        createdAt: Date,
        url: URL?,
        state: BoardCardState,
        queueState: BoardQueueState?,
        timeText: String,
        reason: String,
        detail: String,
        column: BoardColumn,
        holdsUpCount: Int,
        doneDepCount: Int,
        blockers: [BoardBlocker],
        links: BoardLinks,
        isNew: Bool,
        splitFrom: String?,
        isOld: Bool
    ) {
        self.id = id
        self.projectId = projectId
        self.title = title
        self.priority = priority
        self.createdAt = createdAt
        self.url = url
        self.state = state
        self.queueState = queueState
        self.timeText = timeText
        self.reason = reason
        self.detail = detail
        self.column = column
        self.holdsUpCount = holdsUpCount
        self.doneDepCount = doneDepCount
        self.blockers = blockers
        self.links = links
        self.isNew = isNew
        self.splitFrom = splitFrom
        self.isOld = isOld
    }
}

/// Computed board for a single project.
public struct BoardProject: Sendable, Identifiable, Hashable {
    public let id: String
    public let name: String
    public let sourceName: String?
    public let sourceURL: URL?
    public let readingStatus: BoardReadingStatus
    public let readingAsOf: Date?
    public let retryFailedAt: Date?
    public let startNowAllowed: Bool
    /// Open cards (trouble, under way, ready, blocked, aside).
    public let cards: [BoardCard]
    /// Finished cards (done, cancelled).
    public let finished: [BoardCard]
    /// Deduplicated dependency circles within this project.
    public let circles: [[String]]
    /// The root open card holding up the most other tickets (when > 1).
    public let biggestHoldUp: BoardCard?
    /// Tickets started in the tracker or active in the factory.
    public let inProgressCount: Int

    public func cards(inColumn index: Int) -> [BoardCard] {
        cards.filter { $0.column.gridIndex == index }
    }

    public var aside: [BoardCard] {
        cards.filter { $0.column == .aside }
    }

    public func cards(in group: BoardListGroup) -> [BoardCard] {
        switch group {
        case .finished: finished
        default: cards.filter { BoardListGroup(state: $0.state) == group }
        }
    }

    public func count(_ states: BoardCardState...) -> Int {
        let all = cards + finished
        return all.count { states.contains($0.state) }
    }
}

/// Computed queue view matching the web board's `QueueView`.
public struct BoardQueueCard: Sendable, Identifiable, Hashable {
    public let key: String
    public let title: String
    public let priority: BoardPriority
    public let createdAt: Date
    public let url: String?
    public let state: BoardQueueState
    public let blockers: [BoardBlocker]
    public let circle: [String]
    public let done: Int
    public let holdsUp: [String]

    public var id: String { key }
}

public struct BoardQueueView: Sendable, Hashable {
    public let ready: [BoardQueueCard]
    public let waiting: [BoardQueueCard]
    public let inProgress: Int
}

/// Full computed snapshot across all projects, with O(1) card lookup and fast chain queries.
public struct BoardSnapshot: Sendable, Hashable {
    public let projects: [BoardProject]
    public let cardsByID: [String: BoardCard]
    public let projectNames: [String: String]
    /// Open cards in reading order: project by project, column by column, then aside.
    public let readingOrder: [String]
    public let isOffline: Bool

    /// All tickets that `id` waits for, directly or transitively.
    public func upstream(of id: String) -> Set<String> {
        var visited = Set<String>()
        var stack = cardsByID[id]?.links.waitsFor ?? []
        while let current = stack.popLast() {
            if visited.insert(current).inserted {
                if let next = cardsByID[current]?.links.waitsFor {
                    stack.append(contentsOf: next)
                }
            }
        }
        return visited
    }

    /// All tickets that wait for `id`, directly or transitively.
    public func downstream(of id: String) -> Set<String> {
        var visited = Set<String>()
        var stack = cardsByID[id]?.links.blocks ?? []
        while let current = stack.popLast() {
            if visited.insert(current).inserted {
                if let next = cardsByID[current]?.links.blocks {
                    stack.append(contentsOf: next)
                }
            }
        }
        return visited
    }

    /// Both upstream and downstream connected chain of `id` (excluding `id` unless in a cycle).
    public func chain(of id: String) -> Set<String> {
        upstream(of: id).union(downstream(of: id))
    }
}
