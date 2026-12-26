import FactoryModel
import FactoryTheme
import Foundation

public enum BoardColumn: Int, CaseIterable, Hashable, Sendable {
  case needsYou = 0, inProgress = 1, ready = 2, waiting = 3, later = 4

  public func title(isCurrent: Bool) -> String {
    switch self {
    case .needsYou: "Needs you"
    case .inProgress: "In progress"
    case .ready: isCurrent ? "Ready" : "Were ready"
    case .waiting: "Waiting"
    case .later: "Waiting further"
    }
  }
}

public enum BoardQueueState: String, Hashable, Codable, Sendable {
  case ready, wasReady = "was_ready", waiting, look

  public var word: String {
    switch self {
    case .ready: "Ready"
    case .wasReady: "Was ready"
    case .waiting: "Waiting"
    case .look: "Somebody should look"
    }
  }

  public var tone: FactoryTone {
    switch self {
    case .ready: .success
    case .wasReady: .neutral
    case .waiting: .info
    case .look: .attention
    }
  }
}

public enum BoardBlockerState: String, Hashable, Codable, Sendable {
  case ready, wasReady = "was_ready", waiting, look, working
}

public struct BoardBlocker: Hashable, Sendable {
  public let key: TicketKey
  public let state: BoardBlockerState
  public let says: String
}

public enum BoardCardKind: Hashable, Sendable {
  case work(itemID: ItemID, attention: Attention, next: String)
  case approval(ApprovalSummary)
  case trackerInProgress
  case queue(BoardQueueState)
}

public struct BoardCard: Identifiable, Hashable, Sendable {
  public let id: TicketKey
  public let title: String
  public let priority: Open<TicketQueue.Ticket.Priority>?
  public let createdAt: Date?
  public let url: URL?
  public let column: BoardColumn
  public let kind: BoardCardKind
  public let stateWord: String
  public let tone: FactoryTone
  public let summary: String
  public let blockers: [BoardBlocker]
  public let circle: [TicketKey]
  public let doneDependencies: Int
  public let holdsUp: [TicketKey]

  public var priorityText: String? {
    priority.map { $0 == .known(.none) ? "No priority" : "Priority: \($0.word)" }
  }

  public var circleSentence: String? {
    circle.isEmpty
      ? nil
      : "These tickets wait for each other: \(circle.map(\.rawValue).joined(separator: ", ")). Somebody has to remove one link."
  }

  /// Complete spoken description shared by every surface: priority, reason, circle, and all blockers.
  public var accessibilityDescription: String {
    var parts = ["\(id.rawValue), \(title)", stateWord]
    if let priorityText { parts.append(priorityText) }
    if !summary.isEmpty { parts.append(summary) }
    if let circleSentence { parts.append(circleSentence) }
    if !blockers.isEmpty {
      parts.append("Waits for: \(blockers.map { "\($0.key.rawValue), \($0.says)" }.joined(separator: "; "))")
    }
    if doneDependencies > 0 { parts.append("\(doneDependencies) more \(doneDependencies == 1 ? "is" : "are") done") }
    if !holdsUp.isEmpty { parts.append("Waiting for it: \(holdsUp.map(\.rawValue).joined(separator: ", "))") }
    return parts.joined(separator: ". ")
  }
}

public struct BoardEdge: Hashable, Sendable {
  public let from, to: TicketKey
  public let isTrouble: Bool
  public init(from: TicketKey, to: TicketKey, isTrouble: Bool) {
    self.from = from
    self.to = to
    self.isTrouble = isTrouble
  }
}

public struct BoardNotice: Identifiable, Hashable, Sendable {
  public let id: String
  public let tone: FactoryTone
  public let title, message: String
}

public enum BoardPhase: Equatable, Sendable { case loading, failed(String), noTracker, noTicketsToDo, allDone, content }

/// Single one-project projection used by the picture, the list, and the tests.
public struct BoardProjection: Equatable, Sendable {
  /// Matches apps/web's twelve-minute renewal window for tracker answers.
  public static let answerMaxAge: TimeInterval = 12 * 60
  private static let emptyColumns = Array(repeating: [BoardCard](), count: BoardColumn.allCases.count)

  public static let loading = BoardProjection(
    projectName: nil, trackerName: "tracker", phase: .loading, isCurrent: false, isComplete: false,
    backlogCount: 0, isBacklogComplete: true, notices: [], columns: emptyColumns,
    cardsByID: [:], edges: [], inProgressCount: 0
  )

  public static func refused(_ problem: SourceProblem) -> BoardProjection {
    BoardProjection(
      projectName: nil, trackerName: "tracker", phase: .failed(problem.text), isCurrent: false, isComplete: false,
      backlogCount: 0, isBacklogComplete: true, notices: [], columns: emptyColumns,
      cardsByID: [:], edges: [], inProgressCount: 0
    )
  }

  public static func accessRefusal<A, B>(board: ScreenState<A>, queue: ScreenState<B>) -> SourceProblem? {
    if case .failed(.signedOut) = board { return .signedOut }
    if case .failed(.signedOut) = queue { return .signedOut }
    if case .failed(.gone) = board { return .gone }
    if case .failed(.gone) = queue { return .gone }
    return nil
  }

  public let projectName: String?
  public let trackerName: String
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
  public var waitingCount: Int {
    columns[BoardColumn.waiting.rawValue].count + columns[BoardColumn.later.rawValue].count
  }
  public var readyCount: Int { isCurrent ? columns[BoardColumn.ready.rawValue].count : 0 }
  public var wasReadyCount: Int { isCurrent ? 0 : columns[BoardColumn.ready.rawValue].count }

  private static let trackerOrigins: [String: (name: String, host: String)] = ["linear": ("Linear", "linear.app")]

  public static func trackerName(for source: String?) -> String {
    guard let source, !source.isEmpty else { return "tracker" }
    return trackerOrigins[source]?.name ?? source
  }

  /// Validates a ticket link against the tracker's origin, normalizing the default HTTPS port 443.
  public static func validatedURL(_ url: URL?, source: String?) -> URL? {
    guard let url, let source, let expected = trackerOrigins[source],
      let parts = URLComponents(url: url, resolvingAgainstBaseURL: true),
      parts.scheme?.lowercased() == "https", parts.host?.lowercased() == expected.host,
      parts.port == nil || parts.port == 443, parts.user == nil, parts.password == nil
    else { return nil }
    return url
  }

  public static func failureText(_ reason: String) -> String {
    switch reason {
    case "timeout": "It took too long."
    case "unavailable": "It could not be reached."
    case "rate_limited": "The limit of the plan or of the tracker is reached for now."
    case "unauthenticated": "The login to it no longer works. Sign in to it again."
    case "forbidden": "The login may not read these tickets."
    case "malformed_payload": "Its answer contradicted itself or had an unknown form, so nothing of it was used."
    case "unsupported": "The factory can't list the tickets of this tracker."
    default: "Reason: \(reason)."
    }
  }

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
    let isCurrent =
      boardState.isFresh(at: now) && queueState.isFresh(at: now)
      && queue?.failure == nil && answer != nil && !isAnswerOld
    let notices = buildNotices(
      boardState: boardState, queueState: queueState, effectiveSource: effectiveSource,
      tracker: tracker, isAnswerOld: isAnswerOld, now: now
    )

    let endedIDs = Set((board?.ended ?? []).map(\.id))
    let activeItems = (board?.items ?? []).filter { !endedIDs.contains($0.id) }
    var activeByKey: [TicketKey: WorkItem] = Dictionary(minimumCapacity: activeItems.count)
    for item in activeItems where activeByKey[item.ticket] == nil { activeByKey[item.ticket] = item }
    let activeKeys = Set(activeByKey.keys)

    let tickets = answer?.tickets ?? []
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
      let blockers = ticket.dependsOn.compactMap { dep in
        dep.state == .known(.closed)
          ? nil
          : makeBlocker(dep, tickets: tickets, indexByKey: indexByKey, activeKeys: activeKeys, isCurrent: isCurrent)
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
    var trackerStarted: [(index: Int, ticket: TicketQueue.Ticket)] = []
    var inProgressCount = 0

    for (i, ticket) in tickets.enumerated() {
      if ticket.isStarted || activeKeys.contains(ticket.key) {
        inProgressCount += 1
        if ticket.isStarted && !activeKeys.contains(ticket.key) { trackerStarted.append((i, ticket)) }
        continue
      }
      let deps = ticketDeps[i]
      let needsLook = deps.contradictory || !deps.circle.isEmpty || deps.blockers.contains { $0.state == .look }
      let qState: BoardQueueState =
        deps.isConsistentReady ? (isCurrent ? .ready : .wasReady) : (needsLook ? .look : .waiting)
      let col: BoardColumn =
        deps.isConsistentReady
        ? .ready
        : ((!deps.circle.isEmpty || deps.blockers.contains { waitingKeys.contains($0.key) }) ? .later : .waiting)
      columns[col.rawValue].append(
        BoardCard(
          id: ticket.key, title: ticket.title, priority: ticket.priority, createdAt: ticket.createdAt,
          url: validatedURL(ticket.url, source: effectiveSource), column: col, kind: .queue(qState),
          stateWord: qState.word, tone: qState.tone,
          summary: queueSummary(
            blockers: deps.blockers, done: deps.done, contradictoryEmpty: qState == .look && deps.blockers.isEmpty
          ),
          blockers: deps.blockers, circle: deps.circle, doneDependencies: deps.done,
          holdsUp: holdsUpByKey[ticket.key] ?? []
        )
      )
    }

    var needsYouWork: [(rank: Int, seq: Int, card: BoardCard)] = []
    var inProgressWork: [BoardCard] = []
    var shownItemIDs = Set<ItemID>()
    var seq = 0
    for item in activeItems where activeByKey[item.ticket]?.id == item.id {
      shownItemIDs.insert(item.id)
      let status = item.status(in: boardState)
      let idx = indexByKey[item.ticket]
      let qt = idx.map { tickets[$0] }
      let deps = idx.map { ticketDeps[$0] }
      let hasApprovals = !item.approvals.isEmpty
      let needsPerson = hasApprovals || [.stuck, .needsYou, .unknown].contains(status.attention)
      let col: BoardColumn = needsPerson ? .needsYou : .inProgress
      let card = BoardCard(
        id: item.ticket, title: item.title ?? qt?.title ?? "Untitled", priority: qt?.priority,
        createdAt: qt?.createdAt ?? item.startedAt, url: validatedURL(qt?.url, source: effectiveSource),
        column: col, kind: .work(itemID: item.id, attention: status.attention, next: status.next),
        stateWord: hasApprovals ? "Approval needed" : status.attention.word,
        tone: workTone(attention: status.attention, hasApprovals: hasApprovals),
        summary: status.now, blockers: deps?.blockers ?? [], circle: deps?.circle ?? [],
        doneDependencies: deps?.done ?? 0, holdsUp: holdsUpByKey[item.ticket] ?? []
      )
      if needsPerson {
        let rank = status.attention == .stuck ? 0 : (hasApprovals ? 1 : (status.attention == .needsYou ? 2 : 3))
        needsYouWork.append((rank, seq, card)); seq += 1
      } else {
        inProgressWork.append(card)
      }
    }
    for approval in board?.approvals ?? [] where approval.item.map({ !shownItemIDs.contains($0) }) ?? true {
      let card = BoardCard(
        id: TicketKey(approval.id.rawValue), title: approval.title, priority: nil, createdAt: approval.askedAt,
        url: nil, column: .needsYou, kind: .approval(approval), stateWord: "Approval needed", tone: .attention,
        summary: approval.item.map { "Waits for an approval (\($0.rawValue))." } ?? "Waits for an approval.",
        blockers: [], circle: [], doneDependencies: 0, holdsUp: []
      )
      needsYouWork.append((1, seq, card)); seq += 1
    }
    columns[BoardColumn.needsYou.rawValue] = needsYouWork.sorted { ($0.rank, $0.seq) < ($1.rank, $1.seq) }.map(\.card)
    columns[BoardColumn.inProgress.rawValue] =
      inProgressWork + trackerStarted.map { i, t in
        let deps = ticketDeps[i]
        return BoardCard(
          id: t.key, title: t.title, priority: t.priority, createdAt: t.createdAt,
          url: validatedURL(t.url, source: effectiveSource), column: .inProgress, kind: .trackerInProgress,
          stateWord: "In progress", tone: .active, summary: "In progress in \(tracker).",
          blockers: deps.blockers, circle: deps.circle, doneDependencies: deps.done,
          holdsUp: holdsUpByKey[t.key] ?? []
        )
      }

    var cardsByID: [TicketKey: BoardCard] = Dictionary(minimumCapacity: tickets.count + activeByKey.count + seq)
    for col in columns { for card in col { cardsByID[card.id] = card } }

    var edges: [BoardEdge] = []
    var seenEdges = Set<BoardEdge>()
    for col in columns {
      for card in col where !card.blockers.isEmpty {
        let circleSet = Set(card.circle)
        for blocker in card.blockers where cardsByID[blocker.key] != nil {
          let edge = BoardEdge(
            from: blocker.key, to: card.id, isTrouble: blocker.state == .look || circleSet.contains(blocker.key)
          )
          if seenEdges.insert(edge).inserted { edges.append(edge) }
        }
      }
    }

    let backlogCount = answer?.backlogCount ?? 0
    let isBacklogComplete = answer?.isBacklogComplete ?? true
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

  private static func isContradictory(_ ticket: TicketQueue.Ticket) -> Bool {
    ticket.isReady != ticket.dependsOn.allSatisfy { $0.state == .known(.closed) }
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
        if isContradictory(target) { (.look, "Its state is unknown. Somebody should look.") }
        else if !target.isReady { (.waiting, "Waits for others itself") }
        else { isCurrent ? (.ready, "Ready to pick up") : (.wasReady, "Was ready to pick up") }
      } else { (.waiting, "Open") }
    return BoardBlocker(key: dep.key, state: state, says: says)
  }

  /// Iterative Tarjan SCC in O(V + E), returning circle members in tracker ticket order.
  private static func findCircles(tickets: [TicketQueue.Ticket], adjacency: [[Int]]) -> [[TicketKey]] {
    let n = tickets.count
    var (result, index, low, onStack) = (
      Array(repeating: [TicketKey](), count: n), Array(repeating: -1, count: n),
      Array(repeating: 0, count: n), Array(repeating: false, count: n)
    )
    var (stack, nextIndex) = ([Int](), 0)
    for start in 0..<n where index[start] == -1 {
      var frames: [(v: Int, e: Int)] = [(start, 0)]
      (index[start], low[start]) = (nextIndex, nextIndex); nextIndex += 1
      stack.append(start); onStack[start] = true
      while !frames.isEmpty {
        let top = frames.count - 1
        let (v, e) = frames[top]
        if e < adjacency[v].count {
          frames[top].e = e + 1
          let w = adjacency[v][e]
          if index[w] == -1 {
            (index[w], low[w]) = (nextIndex, nextIndex); nextIndex += 1
            stack.append(w); onStack[w] = true; frames.append((w, 0))
          } else if onStack[w] { low[v] = min(low[v], index[w]) }
        } else {
          frames.removeLast()
          if let p = frames.last?.v { low[p] = min(low[p], low[v]) }
          if low[v] == index[v] {
            var comp: [Int] = []
            while let w = stack.popLast() { onStack[w] = false; comp.append(w); if w == v { break } }
            if comp.count > 1 || (comp.count == 1 && adjacency[v].contains(v)) {
              let ordered = comp.sorted().map { tickets[$0].key }
              for m in comp { result[m] = ordered }
            }
          }
        }
      }
    }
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
        if isAnswerOld {
          add("answer-old", .attention, "Old ticket list", "As of \(Clock.short(answer.at)). Which tickets are ready now is unknown.")
        }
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
    if !hasCards, let queue = queueState.value, effectiveSource == nil, queue.answer == nil, queue.failure == nil,
      !queue.isAsking, notices.allSatisfy({ $0.id == "no-tracker" }),
      ({ if case .loading = boardState { false } else { true } })()
    { return .noTracker }
    if boardState.value == nil && queueState.value?.answer == nil {
      if case .failed(let p) = queueState { return .failed(p.text) }
      if case .failed(let p) = boardState { return .failed(p.text) }
      if let f = queueState.value?.failure {
        return .failed("\(tracker) gave no answer. \(failureText(f.reason)) Which tickets are ready is unknown.")
      }
      if case .loading = boardState { return .loading }
      if case .loading = queueState { return .loading }
      if queueState.value?.isAsking == true { return .loading }
      return effectiveSource == nil ? .noTracker : .content
    }
    if !hasCards && notices.isEmpty && isCurrent
      && queueState.value?.answer?.isComplete == true && boardState.value?.nobodyIsNeeded == true
    { return (backlogCount == 0 && isBacklogComplete) ? .allDone : .noTicketsToDo }
    return .content
  }

  private static func workTone(attention: Attention, hasApprovals: Bool) -> FactoryTone {
    if attention == .stuck { return .danger }
    if hasApprovals || attention == .needsYou { return .attention }
    return attention == .working ? .active : (attention == .waiting ? .info : .neutral)
  }

  private static func queueSummary(blockers: [BoardBlocker], done: Int, contradictoryEmpty: Bool) -> String {
    if contradictoryEmpty {
      return done > 0
        ? "Its readiness is unknown. Somebody should look. \(done) \(done == 1 ? "dependency" : "dependencies") done."
        : "Its readiness is unknown. Somebody should look."
    }
    guard !blockers.isEmpty else { return done > 0 ? "\(done) \(done == 1 ? "dependency" : "dependencies") done." : "" }
    let noun = blockers.count == 1 ? "ticket" : "tickets"
    return done > 0
      ? "Waits for \(blockers.count) \(noun). \(done) more \(done == 1 ? "is" : "are") done."
      : "Waits for \(blockers.count) \(noun)."
  }
}
