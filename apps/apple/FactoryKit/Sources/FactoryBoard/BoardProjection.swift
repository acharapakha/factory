import FactoryModel
import FactoryTheme
import Foundation

public enum BoardColumn: Int, CaseIterable, Hashable, Sendable {
  case needsYou = 0, inProgress = 1, ready = 2, waiting = 3, later = 4
  private static let titles = ["Needs you", "In progress", "Ready", "Waiting", "Waiting further"]
  public func title(isCurrent: Bool) -> String {
    self == .ready && !isCurrent ? "Were ready" : Self.titles[rawValue]
  }
}

public enum BoardQueueState: String, Hashable, Codable, Sendable {
  case ready, wasReady = "was_ready", waiting, look
  public var word: String {
    switch self { case .ready: "Ready"; case .wasReady: "Was ready"; case .waiting: "Waiting"; case .look: "Somebody should look" }
  }
  public var tone: FactoryTone {
    switch self { case .ready: .success; case .wasReady: .neutral; case .waiting: .info; case .look: .attention }
  }
}

public enum BoardBlockerState: String, Hashable, Codable, Sendable {
  case ready, wasReady = "was_ready", waiting, look, working
}

public struct BoardBlocker: Hashable, Sendable {
  public let key: TicketKey, state: BoardBlockerState, says: String
}

public enum BoardCardKind: Hashable, Sendable {
  case work(itemID: ItemID, attention: Attention, next: String)
  case approval(ApprovalSummary)
  case trackerInProgress
  case queue(BoardQueueState)
}

public struct BoardCard: Identifiable, Hashable, Sendable {
  public let id: TicketKey
  public let title, stateWord, summary: String
  public let priority: Open<TicketQueue.Ticket.Priority>?
  public let createdAt: Date?
  public let url: URL?
  public let column: BoardColumn
  public let kind: BoardCardKind
  public let tone: FactoryTone
  public let blockers: [BoardBlocker]
  public let circle, holdsUp: [TicketKey]
  public let doneDependencies: Int

  init(
    id: TicketKey, title: String, priority: Open<TicketQueue.Ticket.Priority>? = nil, createdAt: Date? = nil,
    url: URL? = nil, column: BoardColumn, kind: BoardCardKind, stateWord: String, tone: FactoryTone,
    summary: String, blockers: [BoardBlocker] = [], circle: [TicketKey] = [], doneDependencies: Int = 0,
    holdsUp: [TicketKey] = []
  ) {
    self.id = id; self.title = title; self.priority = priority; self.createdAt = createdAt; self.url = url
    self.column = column; self.kind = kind; self.stateWord = stateWord; self.tone = tone; self.summary = summary
    self.blockers = blockers; self.circle = circle; self.doneDependencies = doneDependencies; self.holdsUp = holdsUp
  }

  public var priorityText: String? {
    priority.map { $0 == .known(.none) ? "No priority" : "Priority: \($0.word)" }
  }
  public var circleSentence: String? {
    circle.isEmpty ? nil : "These tickets wait for each other: \(circle.map(\.rawValue).joined(separator: ", ")). Somebody has to remove one link."
  }
  public var accessibilityDescription: String {
    var parts = ["\(id.rawValue), \(title)", stateWord]
    if let priorityText { parts.append(priorityText) }
    if !summary.isEmpty { parts.append(summary) }
    if let circleSentence { parts.append(circleSentence) }
    if !blockers.isEmpty { parts.append("Waits for: \(blockers.map { "\($0.key.rawValue), \($0.says)" }.joined(separator: "; "))") }
    if doneDependencies > 0 { parts.append("\(doneDependencies) more \(doneDependencies == 1 ? "is" : "are") done") }
    if !holdsUp.isEmpty { parts.append("Waiting for it: \(holdsUp.map(\.rawValue).joined(separator: ", "))") }
    return parts.joined(separator: ". ")
  }
}

public struct BoardEdge: Hashable, Sendable {
  public let from, to: TicketKey
  public let isTrouble: Bool
  public init(from: TicketKey, to: TicketKey, isTrouble: Bool) { self.from = from; self.to = to; self.isTrouble = isTrouble }
}

public struct BoardNotice: Identifiable, Hashable, Sendable {
  public let id: String, tone: FactoryTone, title, message: String
}

public enum BoardPhase: Equatable, Sendable { case loading, failed(String), noTracker, noTicketsToDo, allDone, content }

/// Single one-project projection used by the picture, the list, and the tests.
public struct BoardProjection: Equatable, Sendable {
  public static let answerMaxAge: TimeInterval = 12 * 60
  private static let emptyColumns = Array(repeating: [BoardCard](), count: BoardColumn.allCases.count)
  public static let loading = empty(.loading)
  public static func refused(_ problem: SourceProblem) -> BoardProjection { empty(.failed(problem.text)) }
  private static func empty(_ phase: BoardPhase) -> BoardProjection {
    .init(projectName: nil, trackerName: "tracker", phase: phase, isCurrent: false, isComplete: false,
          backlogCount: 0, isBacklogComplete: true, notices: [], columns: emptyColumns, cardsByID: [:], edges: [], inProgressCount: 0)
  }

  public static func accessRefusal<A, B>(board: ScreenState<A>, queue: ScreenState<B>) -> SourceProblem? {
    switch (board, queue) {
    case (.failed(.signedOut), _), (_, .failed(.signedOut)): .signedOut
    case (.failed(.gone), _), (_, .failed(.gone)): .gone
    default: nil
    }
  }

  public let projectName: String?, trackerName: String
  public let phase: BoardPhase
  public let isCurrent, isComplete: Bool
  public let backlogCount: Int
  public let isBacklogComplete: Bool
  public let notices: [BoardNotice]
  public let columns: [[BoardCard]]
  public let cardsByID: [TicketKey: BoardCard]
  public let edges: [BoardEdge]
  public let inProgressCount: Int

  public var isEmpty: Bool { cardsByID.isEmpty }
  public var backlogText: String {
    isBacklogComplete ? (backlogCount == 0 ? "none" : "\(backlogCount)") : "\(backlogCount) or more"
  }
  public var waitingCount: Int { columns[BoardColumn.waiting.rawValue].count + columns[BoardColumn.later.rawValue].count }
  public var readyCount: Int { isCurrent ? columns[BoardColumn.ready.rawValue].count : 0 }
  public var wasReadyCount: Int { isCurrent ? 0 : columns[BoardColumn.ready.rawValue].count }

  private static let trackerOrigins = ["linear": (name: "Linear", host: "linear.app")]
  private static let failureReasons = [
    "timeout": "It took too long.",
    "unavailable": "It could not be reached.",
    "rate_limited": "The limit of the plan or of the tracker is reached for now.",
    "unauthenticated": "The login to it no longer works. Sign in to it again.",
    "forbidden": "The login may not read these tickets.",
    "malformed_payload": "Its answer contradicted itself or had an unknown form, so nothing of it was used.",
    "unsupported": "The factory can't list the tickets of this tracker.",
  ]

  public static func trackerName(for source: String?) -> String {
    guard let source, !source.isEmpty else { return "tracker" }
    return trackerOrigins[source]?.name ?? source
  }

  public static func validatedURL(_ url: URL?, source: String?) -> URL? {
    guard let url, let source, let expected = trackerOrigins[source],
      let parts = URLComponents(url: url, resolvingAgainstBaseURL: true),
      parts.scheme?.lowercased() == "https", parts.host?.lowercased() == expected.host,
      parts.port == nil || parts.port == 443, parts.user == nil, parts.password == nil
    else { return nil }
    return url
  }

  public static func failureText(_ reason: String) -> String { failureReasons[reason] ?? "Reason: \(reason)." }

  public static func make(
    board boardInput: ScreenState<Board>, queue queueInput: ScreenState<TicketQueue>,
    source: String? = nil, now: Date
  ) -> BoardProjection {
    if let refusal = accessRefusal(board: boardInput, queue: queueInput) { return refused(refusal) }
    var (boardState, queueState) = (boardInput, queueInput)
    boardState.apply(.clock(now))
    queueState.apply(.clock(now))

    let (board, queue, answer) = (boardState.value, queueState.value, queueState.value?.answer)
    let effectiveSource = source ?? queue?.source
    let tracker = trackerName(for: effectiveSource)
    let isAnswerOld = answer.map { now.timeIntervalSince($0.at) > answerMaxAge } ?? false
    let isCurrent = boardState.isFresh(at: now) && queueState.isFresh(at: now) && queue?.failure == nil && answer != nil && !isAnswerOld
    let notices = buildNotices(boardState: boardState, queueState: queueState, effectiveSource: effectiveSource,
                               tracker: tracker, isAnswerOld: isAnswerOld, now: now)
    let endedIDs = Set((board?.ended ?? []).map(\.id))
    let activeItems = (board?.items ?? []).filter { !endedIDs.contains($0.id) }
    var activeByKey: [TicketKey: WorkItem] = Dictionary(minimumCapacity: activeItems.count)
    for item in activeItems where activeByKey[item.ticket] == nil { activeByKey[item.ticket] = item }
    let (activeKeys, tickets) = (Set(activeByKey.keys), answer?.tickets ?? [])
    var indexByKey: [TicketKey: Int] = Dictionary(minimumCapacity: tickets.count)
    for (idx, ticket) in tickets.enumerated() where indexByKey[ticket.key] == nil { indexByKey[ticket.key] = idx }

    var openAdj = Array(repeating: [Int](), count: tickets.count)
    var holdsUpByKey: [TicketKey: [TicketKey]] = Dictionary(minimumCapacity: tickets.count)
    for (i, ticket) in tickets.enumerated() {
      var seen = Set<TicketKey>()
      for dep in ticket.dependsOn where dep.state == .known(.open) && seen.insert(dep.key).inserted {
        holdsUpByKey[dep.key, default: []].append(ticket.key)
        if let target = indexByKey[dep.key] { openAdj[i].append(target) }
      }
    }

    let circleByIndex = findCircles(tickets: tickets, adjacency: openAdj)
    let ticketDeps = tickets.enumerated().map { i, ticket in
      let blockers = ticket.dependsOn.compactMap {
        $0.state == .known(.closed)
          ? nil : makeBlocker($0, tickets: tickets, indexByKey: indexByKey, activeKeys: activeKeys, isCurrent: isCurrent)
      }
      return (
        blockers: blockers, circle: circleByIndex[i], done: ticket.dependsOn.count - blockers.count,
        contradictory: ticket.isReady != blockers.isEmpty, isConsistentReady: ticket.isReady && blockers.isEmpty
      )
    }
    let waitingKeys = Set(
      tickets.enumerated()
        .filter { !$1.isStarted && !activeKeys.contains($1.key) && !ticketDeps[$0].isConsistentReady }
        .map(\.element.key)
    )

    var columns = emptyColumns
    var trackerStarted: [(Int, TicketQueue.Ticket)] = []
    var inProgressCount = 0

    for (i, ticket) in tickets.enumerated() {
      if ticket.isStarted || activeKeys.contains(ticket.key) {
        inProgressCount += 1
        if ticket.isStarted && !activeKeys.contains(ticket.key) { trackerStarted.append((i, ticket)) }
        continue
      }
      let deps = ticketDeps[i]
      let needsLook = deps.contradictory || !deps.circle.isEmpty || deps.blockers.contains { $0.state == .look }
      let qState: BoardQueueState = deps.isConsistentReady ? (isCurrent ? .ready : .wasReady) : (needsLook ? .look : .waiting)
      let col: BoardColumn = deps.isConsistentReady
        ? .ready : ((!deps.circle.isEmpty || deps.blockers.contains { waitingKeys.contains($0.key) }) ? .later : .waiting)
      columns[col.rawValue].append(BoardCard(
        id: ticket.key, title: ticket.title, priority: ticket.priority, createdAt: ticket.createdAt,
        url: validatedURL(ticket.url, source: effectiveSource), column: col, kind: .queue(qState),
        stateWord: qState.word, tone: qState.tone,
        summary: queueSummary(blockers: deps.blockers, done: deps.done, unknownEmpty: qState == .look && deps.blockers.isEmpty),
        blockers: deps.blockers, circle: deps.circle, doneDependencies: deps.done, holdsUp: holdsUpByKey[ticket.key] ?? []
      ))
    }

    var needsYouWork: [(rank: Int, seq: Int, card: BoardCard)] = []
    var (inProgressWork, shownItemIDs, seq) = ([BoardCard](), Set<ItemID>(), 0)
    for item in activeItems where activeByKey[item.ticket]?.id == item.id {
      shownItemIDs.insert(item.id)
      let status = item.status(in: boardState)
      let idx = indexByKey[item.ticket]
      let (qt, deps) = (idx.map { tickets[$0] }, idx.map { ticketDeps[$0] })
      let hasApprovals = !item.approvals.isEmpty
      let needsPerson = hasApprovals || [.stuck, .needsYou, .unknown].contains(status.attention)
      let tone: FactoryTone = status.attention == .stuck ? .danger
        : ((hasApprovals || status.attention == .needsYou) ? .attention
          : (status.attention == .working ? .active : (status.attention == .waiting ? .info : .neutral)))
      let card = BoardCard(
        id: item.ticket, title: item.title ?? qt?.title ?? "Untitled", priority: qt?.priority,
        createdAt: qt?.createdAt ?? item.startedAt, url: validatedURL(qt?.url, source: effectiveSource),
        column: needsPerson ? .needsYou : .inProgress,
        kind: .work(itemID: item.id, attention: status.attention, next: status.next),
        stateWord: hasApprovals ? "Approval needed" : status.attention.word, tone: tone, summary: status.now,
        blockers: deps?.blockers ?? [], circle: deps?.circle ?? [], doneDependencies: deps?.done ?? 0,
        holdsUp: holdsUpByKey[item.ticket] ?? []
      )
      if needsPerson {
        let rank = status.attention == .stuck ? 0 : (hasApprovals ? 1 : (status.attention == .needsYou ? 2 : 3))
        needsYouWork.append((rank, seq, card)); seq += 1
      } else { inProgressWork.append(card) }
    }
    for approval in board?.approvals ?? [] where approval.item.map({ !shownItemIDs.contains($0) }) ?? true {
      let summary = approval.item.map { "Waits for an approval (\($0.rawValue))." } ?? "Waits for an approval."
      needsYouWork.append((1, seq, BoardCard(
        id: TicketKey(approval.id.rawValue), title: approval.title, createdAt: approval.askedAt,
        column: .needsYou, kind: .approval(approval), stateWord: "Approval needed", tone: .attention, summary: summary
      )))
      seq += 1
    }
    columns[BoardColumn.needsYou.rawValue] = needsYouWork.sorted { ($0.rank, $0.seq) < ($1.rank, $1.seq) }.map(\.card)
    columns[BoardColumn.inProgress.rawValue] = inProgressWork + trackerStarted.map { i, t in
      let deps = ticketDeps[i]
      return BoardCard(
        id: t.key, title: t.title, priority: t.priority, createdAt: t.createdAt,
        url: validatedURL(t.url, source: effectiveSource), column: .inProgress, kind: .trackerInProgress,
        stateWord: "In progress", tone: .active, summary: "In progress in \(tracker).",
        blockers: deps.blockers, circle: deps.circle, doneDependencies: deps.done, holdsUp: holdsUpByKey[t.key] ?? []
      )
    }

    let cardsByID = Dictionary(uniqueKeysWithValues: columns.joined().map { ($0.id, $0) })
    var (edges, seenEdges) = ([BoardEdge](), Set<BoardEdge>())
    for card in columns.joined() where !card.blockers.isEmpty {
      let circleSet = Set(card.circle)
      for blocker in card.blockers where cardsByID[blocker.key] != nil {
        let edge = BoardEdge(from: blocker.key, to: card.id, isTrouble: blocker.state == .look || circleSet.contains(blocker.key))
        if seenEdges.insert(edge).inserted { edges.append(edge) }
      }
    }

    let (backlogCount, isBacklogComplete) = (answer?.backlogCount ?? 0, answer?.isBacklogComplete ?? true)
    let phase = resolvePhase(
      boardState: boardState, queueState: queueState, effectiveSource: effectiveSource, tracker: tracker,
      isCurrent: isCurrent, hasCards: !cardsByID.isEmpty, notices: notices,
      backlogCount: backlogCount, isBacklogComplete: isBacklogComplete
    )
    return BoardProjection(
      projectName: board?.project, trackerName: tracker, phase: phase, isCurrent: isCurrent,
      isComplete: answer?.isComplete ?? false, backlogCount: backlogCount, isBacklogComplete: isBacklogComplete,
      notices: notices, columns: columns, cardsByID: cardsByID, edges: edges, inProgressCount: inProgressCount
    )
  }

  private static func makeBlocker(
    _ dep: TicketQueue.Ticket.Dependency, tickets: [TicketQueue.Ticket],
    indexByKey: [TicketKey: Int], activeKeys: Set<TicketKey>, isCurrent: Bool
  ) -> BoardBlocker {
    let target = indexByKey[dep.key].map { tickets[$0] }
    let working = activeKeys.contains(dep.key) || target?.isStarted == true
    let (state, says): (BoardBlockerState, String) =
      if dep.state == .known(.cancelled) { (.look, "Cancelled, so it was never done. Somebody should look.") }
      else if dep.state != .known(.open) { (.look, "Its state is unknown. Somebody should look.") }
      else if working { (.working, "In progress") }
      else if let target {
        if target.isReady != target.dependsOn.allSatisfy({ $0.state == .known(.closed) }) {
          (.look, "Its state is unknown. Somebody should look.")
        } else if !target.isReady { (.waiting, "Waits for others itself") }
        else { isCurrent ? (.ready, "Ready to pick up") : (.wasReady, "Was ready to pick up") }
      } else { (.waiting, "Open") }
    return BoardBlocker(key: dep.key, state: state, says: says)
  }

  private static func findCircles(tickets: [TicketQueue.Ticket], adjacency: [[Int]]) -> [[TicketKey]] {
    let n = tickets.count
    var (result, index, low, onStack, stack, next) = (
      Array(repeating: [TicketKey](), count: n), Array(repeating: -1, count: n),
      Array(repeating: 0, count: n), Array(repeating: false, count: n), [Int](), 0
    )
    func visit(_ v: Int) {
      (index[v], low[v]) = (next, next); next += 1
      stack.append(v); onStack[v] = true
      for w in adjacency[v] {
        if index[w] == -1 { visit(w); low[v] = min(low[v], low[w]) }
        else if onStack[w] { low[v] = min(low[v], index[w]) }
      }
      guard low[v] == index[v] else { return }
      var comp: [Int] = []
      while let w = stack.popLast() { onStack[w] = false; comp.append(w); if w == v { break } }
      if comp.count > 1 || (comp.count == 1 && adjacency[v].contains(v)) {
        let ordered = comp.sorted().map { tickets[$0].key }
        for m in comp { result[m] = ordered }
      }
    }
    for start in 0..<n where index[start] == -1 { visit(start) }
    return result
  }

  private static func buildNotices(
    boardState: ScreenState<Board>, queueState: ScreenState<TicketQueue>,
    effectiveSource: String?, tracker: String, isAnswerOld: Bool, now: Date
  ) -> [BoardNotice] {
    var notices: [BoardNotice] = []
    func add(_ id: String, _ tone: FactoryTone, _ title: String, _ message: String) {
      notices.append(.init(id: id, tone: tone, title: title, message: message))
    }
    switch boardState {
    case .failed(let p): add("board-failed", .danger, "Work status unavailable", p.text)
    case .stale: if let note = boardState.staleNote { add("board-stale", .attention, "Work status is old", note) }
    case .loading: add("board-loading", .info, "Loading factory work", "Asking the factory for open work.")
    case .fresh: break
    }
    if let b = boardState.value, !b.knowsAllApprovals {
      add("approvals-incomplete", .attention, "Approvals list is incomplete", "Some open approvals could not be read.")
    }
    switch queueState {
    case .failed(let p): add("queue-failed", .danger, "Ticket queue unavailable", p.text)
    case .stale: if let note = queueState.staleNote { add("queue-stale", .attention, "Ticket queue is old", note) }
    case .loading: add("queue-loading", .info, "Loading tickets", "Asking the factory for the tickets.")
    case .fresh: break
    }
    if let queue = queueState.value {
      if let f = queue.failure {
        let tail = queue.answer != nil ? "The tickets below are from before that." : "Which tickets are ready is unknown."
        add("tracker-failure", .danger, "\(tracker) gave no answer", "Last try \(Clock.age(of: f.at, at: now)). \(failureText(f.reason)) \(tail)")
      }
      if let answer = queue.answer {
        if isAnswerOld { add("answer-old", .attention, "Old ticket list", "As of \(Clock.short(answer.at)). Which tickets are ready now is unknown.") }
        if !answer.isComplete {
          add("answer-incomplete", .attention, "Incomplete ticket list", "The list is not complete. \(tracker) has more tickets than are shown here, or it changed while it was read.")
        }
      } else if queue.failure == nil {
        if effectiveSource == nil && !queue.isAsking {
          add("no-tracker", .neutral, "No ticket tracker", "This project has no ticket tracker that the factory can read.")
        } else {
          add("answer-missing", .info, "No ticket list yet", queue.isAsking ? "\(tracker) is being asked." : "No answer from \(tracker) yet.")
        }
      }
    }
    return notices
  }

  private static func resolvePhase(
    boardState: ScreenState<Board>, queueState: ScreenState<TicketQueue>,
    effectiveSource: String?, tracker: String, isCurrent: Bool, hasCards: Bool, notices: [BoardNotice],
    backlogCount: Int, isBacklogComplete: Bool
  ) -> BoardPhase {
    let boardLoading = if case .loading = boardState { true } else { false }
    if !hasCards, !boardLoading, let queue = queueState.value, effectiveSource == nil,
      queue.answer == nil, queue.failure == nil, !queue.isAsking, notices.allSatisfy({ $0.id == "no-tracker" })
    { return .noTracker }
    if boardState.value == nil && queueState.value?.answer == nil {
      if case .failed(let p) = queueState { return .failed(p.text) }
      if case .failed(let p) = boardState { return .failed(p.text) }
      if let f = queueState.value?.failure {
        return .failed("\(tracker) gave no answer. \(failureText(f.reason)) Which tickets are ready is unknown.")
      }
      if boardLoading || queueState.value?.isAsking == true { return .loading }
      if case .loading = queueState { return .loading }
      return effectiveSource == nil ? .noTracker : .content
    }
    if !hasCards && notices.isEmpty && isCurrent
      && queueState.value?.answer?.isComplete == true && boardState.value?.nobodyIsNeeded == true
    { return (backlogCount == 0 && isBacklogComplete) ? .allDone : .noTicketsToDo }
    return .content
  }

  private static func queueSummary(blockers: [BoardBlocker], done: Int, unknownEmpty: Bool) -> String {
    let doneWord = "\(done) \(done == 1 ? "dependency" : "dependencies") done."
    if unknownEmpty {
      return done > 0 ? "Its readiness is unknown. Somebody should look. \(doneWord)" : "Its readiness is unknown. Somebody should look."
    }
    guard !blockers.isEmpty else { return done > 0 ? doneWord : "" }
    let noun = blockers.count == 1 ? "ticket" : "tickets"
    return done > 0 ? "Waits for \(blockers.count) \(noun). \(done) more \(done == 1 ? "is" : "are") done." : "Waits for \(blockers.count) \(noun)."
  }
}
