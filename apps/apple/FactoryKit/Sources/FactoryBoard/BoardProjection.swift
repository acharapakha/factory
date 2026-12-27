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
    switch self { case .ready: "Ready"; case .wasReady: "Was ready"; case .waiting: "Waiting"; case .look: "Needs a look" }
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
  public let ticketNote: String?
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
    holdsUp: [TicketKey] = [], ticketNote: String? = nil
  ) {
    self.id = id; self.title = title; self.priority = priority; self.createdAt = createdAt; self.url = url
    self.column = column; self.kind = kind; self.stateWord = stateWord; self.tone = tone; self.summary = summary
    self.ticketNote = ticketNote
    self.blockers = blockers; self.circle = circle; self.doneDependencies = doneDependencies; self.holdsUp = holdsUp
  }

  func linkLabel(in tracker: String) -> String {
    ticketNote == nil ? "Open \(id.rawValue) in \(tracker)" : "Open the ticket with this key in \(tracker) (\(id.rawValue))"
  }
  public var priorityText: String? { priority.map { $0 == .known(.none) ? "No priority" : "Priority: \($0.word)" } }
  public var circleSentence: String? {
    circle.isEmpty ? nil : "These tickets wait for each other: \(circle.map(\.rawValue).joined(separator: ", ")). Somebody has to remove one link."
  }
  public var accessibilityDescription: String {
    var parts = ["\(id.rawValue), \(title)", stateWord]
    if !summary.isEmpty { parts.append(summary) }
    if let ticketNote { parts.append(ticketNote) }
    if let priorityText { parts.append(priorityText) }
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
    .init(projectName: nil, trackerName: trackerName(for: nil), phase: phase, isCurrent: false, isComplete: false,
          backlogCount: 0, isBacklogComplete: true, notices: [], columns: emptyColumns, cardsByID: [:], edges: [], inProgressCount: nil, startHold: nil)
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
  /// Started tickets of the tracker, also those under Needs you. Nil when they are unknown.
  public let inProgressCount: Int?
  /// Why none of the ready tickets can be started now.
  public let startHold: String?

  /// The one way to count: the cards of the column. The summary shows the same numbers.
  public func countText(for column: BoardColumn) -> String {
    let count = columns[column.rawValue].count
    if column == .inProgress && inProgressCount == nil && count == 0 { return "unknown" }
    return "\(count)\(!isComplete && column != .needsYou ? "+" : "")"
  }

  public var isEmpty: Bool { cardsByID.isEmpty }
  public var backlogText: String { isBacklogComplete ? (backlogCount == 0 ? "none" : "\(backlogCount)") : "\(backlogCount) or more" }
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
    guard let source, !source.isEmpty else { return "the tracker" }
    return trackerOrigins[source]?.name ?? source
  }

  /// The card of one ticket exactly as the board shows it, for a page of its own. Nil when the factory's work stands there.
  public static func ticket(
    _ key: TicketKey, board: ScreenState<Board>, queue: ScreenState<TicketQueue>, now: Date = Date()
  ) -> BoardCard? {
    guard let card = make(board: board, queue: queue, now: now).cardsByID[key] else { return nil }
    return switch card.kind {
    case .queue, .trackerInProgress: card
    case .work, .approval: nil
    }
  }

  private static func capitalized(_ name: String) -> String { name.prefix(1).uppercased() + name.dropFirst() }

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
      let blockers = ticket.dependsOn.compactMap {
        $0.state == .known(.closed)
          ? nil : makeBlocker($0, tickets: tickets, indexByKey: indexByKey, isCurrent: isCurrent)
      }
      return (
        needsLook: !circleByIndex[i].isEmpty || blockers.contains { $0.state == .look },
        blockers: blockers, circle: circleByIndex[i], done: ticket.dependsOn.count - blockers.count,
        contradictory: ticket.isReady != blockers.isEmpty, isConsistentReady: ticket.isReady && blockers.isEmpty
      )
    }
    let waitingKeys = Set(
      tickets.enumerated()
        .filter { !$1.isStarted && !ticketDeps[$0].isConsistentReady }
        .map(\.element.key)
    )

    var columns = emptyColumns
    var started: [(Int, TicketQueue.Ticket)] = []

    for (i, ticket) in tickets.enumerated() {
      if ticket.isStarted {
        started.append((i, ticket))
        continue
      }
      let deps = ticketDeps[i]
      let needsLook = deps.contradictory || deps.needsLook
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
    var inProgressWork = [BoardCard]()
    // The same ones that the list under Needs you holds, also when they are old.
    let needed = Set(((board?.needsYou ?? []) + (board?.unknown ?? [])).map(\.id))
    let urgency = Dictionary(uniqueKeysWithValues: (board?.approvals ?? []).enumerated().map { ($1.id, $0) })
    let endedIDs = Set((board?.ended ?? []).map(\.id))
    let work = (board?.items ?? []).filter { !endedIDs.contains($0.id) }
    let byKey = Dictionary(grouping: work, by: \.ticket)
    for (seq, item) in work.enumerated() {
      let status = item.status(in: boardState)
      // The key locates tracker facts on the board. Even identical titles cannot prove identity.
      let index = indexByKey[item.ticket]
      let first = byKey[item.ticket]?.first?.id == item.id
      let idx = index.flatMap { first && tickets[$0].isStarted ? $0 : nil }
      let separate = !first || (index != nil && idx == nil)
      let cardID = separate ? TicketKey("\(item.ticket) (\(item.id))") : item.ticket
      let (qt, deps) = (idx.map { tickets[$0] }, idx.map { ticketDeps[$0] })
      let isStuck = status.attention == .stuck
      // One card for the item and what it asks. Several requests are listed on the item's page.
      let request = item.approvals.first
      let mark = isStuck ? nil : item.approvals.lazy.compactMap(\.critical.warning).first
      let ticketNote = qt.flatMap { ticket -> String? in
        if let title = item.title, title != ticket.title { return "The ticket with this key has a different title." }
        // That work on it is under way says the card itself.
        return deps?.needsLook == true ? "The ticket with this key needs attention." : nil
      }
      let needsPerson = request != nil || needed.contains(item.id)
      let tone: FactoryTone = isStuck || mark != nil ? .danger
        : ((request != nil || status.attention == .needsYou) ? .attention
          : (status.attention == .working ? .active : (status.attention == .waiting ? .info : .neutral)))
      let card = BoardCard(
        id: cardID, title: item.title ?? "Untitled", priority: qt?.priority,
        createdAt: item.startedAt, url: validatedURL(qt?.url, source: effectiveSource),
        column: needsPerson ? .needsYou : .inProgress,
        kind: item.approvals.count == 1 && !isStuck
          ? .approval(item.approvals[0]) : .work(itemID: item.id, attention: status.attention, next: status.next),
        stateWord: mark ?? (request != nil && !isStuck ? .needsYou : status.attention).word, tone: tone, summary: status.now,
        blockers: deps?.blockers ?? [], circle: deps?.circle ?? [], doneDependencies: deps?.done ?? 0,
        holdsUp: idx == nil ? [] : holdsUpByKey[cardID] ?? [], ticketNote: ticketNote
      )
      if needsPerson {
        let rank = isStuck ? 0 : request != nil ? 1 : (status.attention == .needsYou ? 2 : 3)
        needsYouWork.append((rank, rank == 1 ? request.flatMap { urgency[$0.id] } ?? seq : seq, card))
      } else { inProgressWork.append(card) }
    }
    let shown = Set(work.map(\.id))
    for (seq, approval) in (board?.approvals ?? []).enumerated() where approval.item.map({ !shown.contains($0) }) ?? true {
      let mark = approval.critical.warning
      let summary = approval.item == nil ? "It waits for your approval." : "It waits for your approval. Its item is older than those shown here."
      let key = TicketKey(approval.id.rawValue)
      let id = indexByKey[key] == nil && byKey[key] == nil ? key : TicketKey("Approval (\(key))")
      needsYouWork.append((1, seq, BoardCard(
        id: id, title: approval.title, createdAt: approval.askedAt,
        column: .needsYou, kind: .approval(approval), stateWord: mark ?? Attention.needsYou.word, tone: mark == nil ? .attention : .danger, summary: summary
      )))
    }
    columns[BoardColumn.needsYou.rawValue] = needsYouWork.sorted { ($0.rank, $0.seq) < ($1.rank, $1.seq) }.map(\.card)
    columns[BoardColumn.inProgress.rawValue] = inProgressWork + started.compactMap { i, t in
      guard byKey[t.key] == nil else { return nil }
      let deps = ticketDeps[i]
      return BoardCard(
        id: t.key, title: t.title, priority: t.priority, createdAt: t.createdAt,
        url: validatedURL(t.url, source: effectiveSource), column: .inProgress, kind: .trackerInProgress,
        stateWord: deps.needsLook ? BoardQueueState.look.word : "In progress", tone: deps.needsLook ? .attention : .active,
        summary: "In progress in \(tracker) or this factory.",
        blockers: deps.blockers, circle: deps.circle, doneDependencies: deps.done, holdsUp: holdsUpByKey[t.key] ?? []
      )
    }

    let cardsByID = Dictionary(uniqueKeysWithValues: columns.joined().map { ($0.id, $0) })
    var (edges, seenEdges) = ([BoardEdge](), Set<BoardEdge>())
    for card in columns.joined() where !card.blockers.isEmpty {
      let circleSet = Set(card.circle)
      for blocker in card.blockers where indexByKey[blocker.key] != nil {
        let edge = BoardEdge(from: blocker.key, to: card.id, isTrouble: blocker.state == .look || circleSet.contains(blocker.key))
        if seenEdges.insert(edge).inserted { edges.append(edge) }
      }
    }

    let openWork = board?.openWork ?? []
    let isHeld = isCurrent && !openWork.isEmpty && !columns[BoardColumn.ready.rawValue].isEmpty
    let (backlogCount, isBacklogComplete) = (answer?.backlogCount ?? 0, answer?.isBacklogComplete ?? true)
    let phase = resolvePhase(
      boardState: boardState, queueState: queueState, effectiveSource: effectiveSource, tracker: tracker,
      isCurrent: isCurrent, hasCards: !cardsByID.isEmpty, notices: notices,
      backlogCount: backlogCount, isBacklogComplete: isBacklogComplete
    )
    return BoardProjection(
      projectName: board?.project, trackerName: tracker, phase: phase, isCurrent: isCurrent,
      isComplete: answer?.isComplete ?? false, backlogCount: backlogCount, isBacklogComplete: isBacklogComplete,
      notices: notices, columns: columns, cardsByID: cardsByID, edges: edges, inProgressCount: answer == nil ? nil : started.count,
      startHold: isHeld ? StartHold.openWork(openWork).text : nil
    )
  }

  private static func makeBlocker(
    _ dep: TicketQueue.Ticket.Dependency, tickets: [TicketQueue.Ticket],
    indexByKey: [TicketKey: Int], isCurrent: Bool
  ) -> BoardBlocker {
    let target = indexByKey[dep.key].map { tickets[$0] }
    let (state, says): (BoardBlockerState, String) =
      if dep.state == .known(.cancelled) { (.look, "Cancelled, so it was never done. Somebody should look.") }
      else if dep.state != .known(.open) { (.look, "Its state is unknown. Somebody should look.") }
      else if target?.isStarted == true { (.working, "In progress") }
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
    func addScreen<T>(_ prefix: String, _ label: String, _ loadingTitle: String, _ loadingBody: String, _ state: ScreenState<T>) {
      switch state {
      case .failed(let p): add("\(prefix)-failed", .danger, "\(label) unavailable", p.text)
      case .stale: if let note = state.staleNote { add("\(prefix)-stale", .attention, "\(label) is old", note) }
      case .loading: add("\(prefix)-loading", .info, loadingTitle, loadingBody)
      case .fresh: break
      }
    }
    addScreen("board", "Work status", "Loading factory work", "Asking the factory for open work.", boardState)
    if let b = boardState.value, !b.knowsAllApprovals {
      add("approvals-incomplete", .attention, "Approvals list is incomplete", "Some open approvals could not be read.")
    }
    addScreen("queue", "Ticket queue", "Loading tickets", "Asking the factory for the tickets.", queueState)
    if let queue = queueState.value {
      if let f = queue.failure {
        let tail = queue.answer != nil ? "The tickets below are from before that." : "Which tickets are ready is unknown."
        add("tracker-failure", .danger, "\(capitalized(tracker)) gave no answer", "Last try \(Clock.age(of: f.at, at: now)). \(failureText(f.reason)) \(tail)")
      }
      if let answer = queue.answer {
        if isAnswerOld { add("answer-old", .attention, "Old ticket list", "As of \(Clock.short(answer.at)). Which tickets are ready now is unknown.") }
        if !answer.isComplete {
          add("answer-incomplete", .attention, "Incomplete ticket list", "The list is not complete. \(capitalized(tracker)) has more tickets than are shown here, or it changed while it was read.")
        }
      } else if queue.failure == nil {
        if effectiveSource == nil && !queue.isAsking {
          add("no-tracker", .neutral, "No ticket tracker", "This project has no ticket tracker that the factory can read.")
        } else {
          add("answer-missing", .info, "No ticket list yet", queue.isAsking ? "\(capitalized(tracker)) is being asked." : "No answer from \(tracker) yet.")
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
        return .failed("\(capitalized(tracker)) gave no answer. \(failureText(f.reason)) Which tickets are ready is unknown.")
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

extension Critical {
  /// The word on a card that needs more care than others.
  fileprivate var warning: String? {
    switch self {
    case .critical: "Critical"
    case .unknown: "Criticality unknown"
    case .notCritical: nil
    }
  }
}
