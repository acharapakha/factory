import Foundation
import Observation

/// Losing access on either read takes all that was read of the project, including questions still in flight.
@MainActor @Observable public final class BoardReads {
  // A live screen must renew its own refused read.
  fileprivate var refused: [ObjectIdentifier: SourceProblem] = [:]
  var problem: SourceProblem? {
    refused.values.contains(.signedOut) ? .signedOut : refused.values.first
  }
  fileprivate let boards = NSHashTable<ScreenController<Board>>.weakObjects()
  fileprivate let queues = NSHashTable<ScreenController<TicketQueue>>.weakObjects()
  fileprivate let cards = NSHashTable<ScreenController<ApprovalCard>>.weakObjects()
  fileprivate let details = NSHashTable<ScreenController<ItemDetail>>.weakObjects()
  private let desks = NSHashTable<FactoryDesk>.weakObjects()
  func follow(_ desk: FactoryDesk) { desks.add(desk) }
  /// How often access was lost. What was kept before the last time may no longer be shown.
  private(set) var losses = 0
  var refusesQueue: Bool { refused[ObjectIdentifier(TicketQueue.self)] != nil }
  public nonisolated init() {}

  fileprivate func answered(_ read: ObjectIdentifier) {
    guard !refused.isEmpty else { return }
    refused.removeValue(forKey: read)
    if boards.allObjects.isEmpty { refused.removeValue(forKey: ObjectIdentifier(Board.self)) }
    if queues.allObjects.isEmpty { refused.removeValue(forKey: ObjectIdentifier(TicketQueue.self)) }
  }

  fileprivate func refuse(_ read: ObjectIdentifier, _ problem: SourceProblem) {
    refused[read] = problem
    losses += 1
    for board in boards.allObjects { board.invalidate() }
    for queue in queues.allObjects { queue.invalidate() }
    for card in cards.allObjects { card.invalidate() }
    for detail in details.allObjects { detail.invalidate() }
    for desk in desks.allObjects { desk.accessWasLost(problem) }
  }
}

/// Keeps one screen up to date. A view starts it with `.task { await controller.run() }` and shows `state`.
@MainActor @Observable
public final class ScreenController<Value: Sendable> {
  private var answer = ScreenState<Value>.loading
  public var state: ScreenState<Value> {
    if let problem = boardReads?.problem { return .failed(problem) }
    return answer
  }
  public private(set) var isAsking = false
  /// The time of the last question that got an answer. It stays when the answer itself is taken away.
  private(set) var lastAnswered: Date?

  @ObservationIgnored private let read: @Sendable () async throws(SourceProblem) -> Value
  @ObservationIgnored private let changes: @Sendable () -> AsyncStream<Void>
  @ObservationIgnored let now: @Sendable () -> Date
  @ObservationIgnored private var question: Task<Void, Never>?

  public init(
    changes: @escaping @Sendable () -> AsyncStream<Void>, now: @escaping @Sendable () -> Date = { Date() },
    read: @escaping @Sendable () async throws(SourceProblem) -> Value
  ) {
    self.changes = changes
    self.now = now
    self.read = read
  }

  @ObservationIgnored private var boardReads: BoardReads?

  /// Being refused a card or an item says nothing about the rest of the project.
  private var isProjectRead: Bool { Value.self == Board.self || Value.self == TicketQueue.self }

  fileprivate func invalidate() {
    question?.cancel()
    question = nil
    isAsking = false
    answer = .loading
  }

  /// Asks now and at each sign of the source, until the view is gone.
  public func run() async {
    let aging = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(5))
        self?.look()
      }
    }
    defer { aging.cancel() }
    look()
    await refresh()
    for await _ in changes() { await refresh() }
  }

  /// Asks now. Whoever asks while a question is open waits for the same answer.
  public func refresh() async {
    if !isProjectRead, boardReads?.problem != nil { return }
    if let question { return await question.value }
    answer.apply(.retry)
    isAsking = true
    let asked = Task { [read, now] in
      // The time of the question, so that the value is never older than it seems.
      let at = now()
      do throws(SourceProblem) {
        let value = try await read()
        guard !Task.isCancelled else { return }
        answer.apply(.answered(value, at: at))
        lastAnswered = at
        boardReads?.answered(ObjectIdentifier(Value.self))
        // An answer can take so long that it is old when it comes.
        look()
      } catch {
        guard !Task.isCancelled else { return }
        if isProjectRead, let boardReads, error == .signedOut || error == .gone {
          boardReads.refuse(ObjectIdentifier(Value.self), error)
          return
        }
        answer.apply(.problem(error))
      }
      isAsking = false
      question = nil
    }
    question = asked
    await asked.value
  }

  /// Marks an answer that has become old. `run` does this by itself.
  public func look() { answer.apply(.clock(now())) }
}

extension ScreenController where Value == Board {
  public static func board(_ source: any FactorySource) -> ScreenController {
    let screen = ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.board() }
    screen.boardReads = source.boardReads
    source.boardReads.boards.add(screen)
    return screen
  }
}
extension ScreenController where Value == TicketQueue {
  public static func queue(_ source: any FactorySource) -> ScreenController {
    let screen = ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.queue(.whenOld) }
    screen.boardReads = source.boardReads
    source.boardReads.queues.add(screen)
    return screen
  }
}
extension ScreenController where Value == ItemDetail {
  public static func detail(of item: ItemID, _ source: any FactorySource) -> ScreenController {
    let screen = ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.detail(of: item) }
    screen.boardReads = source.boardReads
    source.boardReads.details.add(screen)
    return screen
  }
}
extension ScreenController where Value == ApprovalCard {
  public static func approval(_ id: ApprovalID, _ source: any FactorySource) -> ScreenController {
    let screen = ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.approval(id) }
    screen.boardReads = source.boardReads
    source.boardReads.cards.add(screen)
    return screen
  }
}
