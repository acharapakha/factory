import FactoryModel
import Foundation
import Security
import Synchronization
import Testing

@testable import FactoryAPI

/// The examples of the contract, which its own tests hold valid.
private enum Example {
  static let folder = URL(filePath: #filePath).deletingLastPathComponent()
    .appending(path: "../../../../../packages/contracts/fixtures/valid").standardized

  static func value(_ path: String) throws -> [String: Any] {
    let file = try JSONSerialization.jsonObject(with: Data(contentsOf: folder.appending(path: "\(path).json")))
    return try #require((file as? [String: Any])?["value"] as? [String: Any])
  }
  static func all(_ schema: String) throws -> [Data] {
    let names = try FileManager.default.contentsOfDirectory(atPath: folder.appending(path: schema).path())
    #expect(!names.isEmpty)
    return try names.map { try data(value("\(schema)/\($0.dropLast(5))")) }
  }
  static func data(_ value: [String: Any]) throws -> Data { try JSONSerialization.data(withJSONObject: value) }
}

private struct FixedLogin: LoginStore {
  var kept: String? = "made-up-login"
  /// Keeps the server running as long as somebody can ask it.
  var server: LocalServer?
  /// The only factory that it is for. Nil for any.
  var factory: URL?
  func token(for asked: URL) throws -> String? { factory == nil || factory == asked ? kept : nil }
  func keep(_: String, for _: URL) throws {}
  func forget(_: URL) throws {}
}

private let project = "/v1/projects/proj-1"

/// A factory with the contract's examples: two items, and one request that waits for the second.
private struct World {
  var approval: [String: Any]
  var mark: [String: Any]
  var evidence: [String: Any]
  /// Paths whose answer is not from this world.
  var others: [String: LocalServer.Answer] = [:]
  /// Changes the page of the inbox before it is sent.
  var turn: @Sendable ([String: Any]) -> [[String: Any]] = { [$0] }

  init() throws {
    approval = try Example.value("human-desk/ApprovalView/replacement")
    approval["state"] = "pending"
    approval["title"] = "Turned \u{202e} around"
    approval["actions"] = [["operationId": "SubmitApprovalDecision", "targetId": "appr-1", "stepUpRequired": true]]
    mark = try Example.value("human-desk/ApprovalMark/basic")
    mark["scopeDigest"] = try #require((approval["scope"] as? [String: Any])?["scopeDigest"])
    evidence = try Example.value("human-desk/DeskEvidence/basic")
  }

  func answers() throws -> [String: Data] {
    var page = try Example.value("human-desk/DeskPage/basic")
    var entry = try #require((page["entries"] as? [[String: Any]])?.first)
    var body = try #require(entry["body"] as? [String: Any])
    body["value"] = ["variant": "inline", "data": ["variant": "approval", "view": approval]]
    entry["body"] = body
    entry["thread"] = ["itemId": "item-2"]
    page["entries"] = turn(entry)
    return [
      "\(project)/work": try Example.data(Example.value("work/WorkList/two-items")),
      "\(project)/inbox": try Example.data(page),
      "\(project)/approvals/appr-1": try Example.data(approval),
      "\(project)/approvals/appr-1/mark": try Example.data(mark),
      "\(project)/inbox/appr-1/evidence/diff-1": try Example.data(evidence),
      "\(project)/work/item-1/review": try Example.data(Example.value("work/WorkReview/answered")),
    ]
  }
  func serve() async throws -> (LocalServer, HTTPSource) {
    let (answers, others) = (try answers(), others)
    let server = try await LocalServer { path in others[path] ?? answers[path].map { .init(body: $0) } }
    return (server, try connect(server))
  }
}
private func connect(_ server: LocalServer) throws -> HTTPSource {
  try #require(HTTPSource(address: server.address, project: "proj-1", logins: FixedLogin(server: server)))
}
private func problem(_ ask: () async throws -> Void) async -> SourceProblem? {
  do { try await ask() } catch { return error as? SourceProblem }
  return nil
}

/// Why: a type that is written wrong would show a healthy factory as one that gives no answer.
@Test func everyExampleOfTheContractIsUnderstood() throws {
  func check<Answer: Decodable>(_ type: Answer.Type, _ schema: String) throws {
    for data in try Example.all(schema) { _ = try Transport.decoder.decode(type, from: data) }
  }
  try check(Wire.WorkList.self, "work/WorkList")
  try check(Wire.WorkReview.self, "work/WorkReview")
  try check(Wire.TicketText.self, "intake/TicketText")
  try check(Wire.TicketQueue.self, "intake/TicketQueue")
  try check(Wire.SpendRollup.self, "usage/SpendRollup")
  try check(Wire.DeskPage.self, "human-desk/DeskPage")
  try check(Wire.DeskBody.self, "human-desk/DeskBody")
  try check(Wire.DeskEvidence.self, "human-desk/DeskEvidence")
  try check(Wire.ApprovalView.self, "human-desk/ApprovalView")
  try check(Wire.ApprovalMark.self, "human-desk/ApprovalMark")
}

@Test func missingWorkflowNamesOnlyTheRevisionShown() async throws {
  var world = try World()
  let list = try Example.data(Example.value("work/WorkList/two-items"))
  let text = String(decoding: list, as: UTF8.self).replacing(
    #""pullRequest":"#, with: #""waitsFor":{"kind":"workflow_missing"},"pullRequest":"#, maxReplacements: 1)
  world.others["\(project)/work"] = .init(body: Data(text.utf8))
  let (_, source) = try await world.serve()
  let board = try await source.board()
  let item = try #require(board.item("item-2"))
  let fresh = item.status(in: .fresh(board, readAt: .now))
  #expect(fresh.recoveryCommand ==
    #"node apps/cli/src/main.ts --project proj-1 cancel item-2 "End item-2 even though its workflows may still run and publish" --revision 1"#)
  #expect(item.status(in: .stale(board, readAt: .now, problem: nil)).recoveryCommand == nil)
  var unsafe = item.record
  unsafe.version = ItemVersion(revision: "1; exit", stoppedRuns: [])
  let invalid = Board(
    project: board.project, asOf: .now, records: [unsafe], hasOlder: false, approvals: [], knowsAllApprovals: true)
  #expect(invalid.item(item.id)?.status.recoveryCommand == nil)
}

@Test func theBoardIsReadWithTheLogin() async throws {
  let (server, source) = try await World().serve()
  let board = try await source.board()
  #expect(board.items.map(\.id) == ["item-2", "item-1"])
  #expect(board.hasOlder && board.knowsAllApprovals)
  let approval = try #require(board.approvals.first)
  #expect(approval.item == "item-2" && approval.isDecidable)
  #expect(approval.title == "Turned \\u{202e} around")
  guard case .critical(let hits) = approval.critical else {
    Issue.record("\(approval.critical)")
    return
  }
  #expect(hits.first?.rule == "stored_data")
  #expect(board.ended.first?.status.now == "Failed. \(reasonText("ci_failed"))")
  #expect(server.questions.allSatisfy { $0.head.contains("Authorization: Bearer made-up-login\r\n") })
  #expect(server.questions.contains { $0.target == "\(project)/inbox?state=open&limit=100" })
}

/// Why: "not critical" is what lets the owner decide quickly, so one answer alone may not say it.
@Test func notCriticalNeedsTheEvidenceToo() async throws {
  var world = try World()
  world.mark["state"] = "not_critical"
  world.mark["mark"] = ["hits": [Any]()]
  let (_, alone) = try await world.serve()
  #expect(try await alone.board().approvals.first?.critical == .unknown)

  var bundle = try #require(world.approval["bundle"] as? [String: Any])
  var items = try #require(bundle["items"] as? [[String: Any]])
  var ref = try #require(items[1]["ref"] as? [String: Any])
  ref["kind"] = "critical_mark"
  items[1]["ref"] = ref
  items[1]["digest"] = HTTPSource.digest(Data(#"{"hits":[]}"#.utf8))
  bundle["items"] = items
  world.approval["bundle"] = bundle
  let (_, both) = try await world.serve()
  #expect(try await both.board().approvals.first?.critical == .notCritical)
}

/// The same request once more, under another ID.
@Sendable private func again(_ entry: [String: Any], as id: String) -> [String: Any] {
  var entry = entry
  var body = entry["body"] as? [String: Any] ?? [:]
  var value = body["value"] as? [String: Any] ?? [:]
  var data = value["data"] as? [String: Any] ?? [:]
  var view = data["view"] as? [String: Any] ?? [:]
  var scope = view["scope"] as? [String: Any] ?? [:]
  scope["approvalId"] = id
  view["scope"] = scope
  data["view"] = view
  value["data"] = data
  body["value"] = value
  entry["body"] = body
  return entry
}

/// Why: a digest doesn't hold the request's ID, so what is known of one says nothing about its twin.
@Test func aMarkBelongsToOneRequest() async throws {
  var world = try World()
  world.turn = { [$0, again($0, as: "appr-9")] }
  let (_, source) = try await world.serve()
  let approvals = try await source.board().approvals
  guard case .critical = approvals.first(where: { $0.id == "appr-1" })?.critical else {
    Issue.record("\(approvals)")
    return
  }
  #expect(approvals.first { $0.id == "appr-9" }?.critical == .unknown)
}

/// Why: an empty list may say that nobody is needed, so what wasn't understood has to count.
@Test func anInboxIsWholeOnlyWhenAllOfItIsUnderstood() async throws {
  var world = try World()
  func isWhole(_ turn: @escaping @Sendable ([String: Any]) -> [[String: Any]]) async throws -> Bool {
    world.turn = turn
    let (_, source) = try await world.serve()
    return try await source.board().knowsAllApprovals
  }
  @Sendable func with(_ entry: [String: Any], _ value: [String: Any]) -> [[String: Any]] {
    var entry = entry
    var body = entry["body"] as? [String: Any] ?? [:]
    body["value"] = value
    entry["body"] = body
    return [entry]
  }
  #expect(try await isWhole { _ in [] })
  #expect(try await isWhole { [$0] })
  #expect(try await !isWhole { with($0, ["variant": "inline", "data": ["variant": "something_new"]]) })
  #expect(try await !isWhole { with($0, ["variant": "elsewhere"]) })
  #expect(try await !isWhole { [$0.merging(["projectId": "proj-2"]) { $1 }] })
}

/// Why: whoever is signed out must not go on seeing the owner's work, whichever part said so.
@Test(arguments: ["inbox", "approvals/appr-1/mark", "inbox/appr-1/evidence/diff-1", "work/item-1/spend"])
func oneRefusedLoginEndsTheWholeRead(_ part: String) async throws {
  var world = try World()
  let refused = Data(#"{"code":"unauthenticated"}"#.utf8)
  world.others["\(project)/\(part)"] = .init(status: 401, type: "application/problem+json", body: refused)
  let (_, source) = try await world.serve()
  let said = await problem {
    switch part {
    case "work/item-1/spend": _ = try await source.detail(of: "item-1")
    case "inbox": _ = try await source.board()
    default: _ = try await source.approval("appr-1")
    }
  }
  #expect(said == .signedOut)
}

/// Why: a hundred marks that each take their time would hold up the board for many minutes. The time is long enough for a phone
/// that has just started.
@Test func theBoardHasOneDeadline() async throws {
  var world = try World()
  world.turn = { entry in (0..<20).map { again(entry, as: "appr-\($0)") } }
  let answers = try world.answers()
  let server = try await LocalServer { path in
    if path.hasSuffix("/mark") { Thread.sleep(forTimeInterval: 0.5) }
    return answers[path].map { .init(body: $0) }
  }
  let source = try #require(
    HTTPSource(
      address: server.address, project: "proj-1", logins: FixedLogin(server: server), answersWithin: .seconds(3)))
  var board: Board?
  let took = try await ContinuousClock().measure { board = try await source.board() }
  #expect(took < .seconds(7))
  #expect(board?.approvals.count == 20 && board?.approvals.last?.critical == .unknown)
}

/// Why: the owner would approve something else than they read.
@Test func onlyTheChangeOfTheRequestIsShown() async throws {
  var world = try World()
  let (_, right) = try await world.serve()
  guard case .shown(let change) = try await right.approval("appr-1").change else {
    Issue.record("The change is not shown")
    return
  }
  #expect(change.bytes == Data("hi".utf8) && !change.isComplete)
  world.evidence["bytes"] = Data("ho".utf8).base64EncodedString()
  let (_, wrong) = try await world.serve()
  #expect(try await wrong.approval("appr-1").change == .differs)
}

@Test func aClosedRequestSaysHowItWasClosed() async throws {
  func end(_ state: String, _ cause: String? = nil) async throws -> ApprovalEnd? {
    var world = try World()
    world.approval["state"] = state
    world.approval["voidCause"] = cause
    return try await world.serve().1.approval("appr-1").end
  }
  #expect(try await end("pending") == nil)
  #expect(try await end("approved") == .approved)
  #expect(try await end("consumed") == .used)
  #expect(try await end("denied") == .denied)
  #expect(try await end("expired") == .expired)
  #expect(try await end("voided", "revoked") == .withdrawn)
  #expect(try await end("voided", "item_cancelled") == .voided)
  #expect(try await end("something_new") == .unknown)
}

@Test func onePartOfAnItemIsShownWithoutTheOther() async throws {
  let (_, source) = try await World().serve()
  let detail = try await source.detail(of: "item-1")
  guard case .answered(_, let answer) = detail.review else {
    Issue.record("\(String(describing: detail.review))")
    return
  }
  #expect(!answer.summary.isEmpty)
  #expect(detail.usage == nil)
  var other = try World()
  var review = try Example.value("work/WorkReview/answered")
  review["projectId"] = "proj-2"
  other.others["\(project)/work/item-1/review"] = .init(body: try Example.data(review))
  let (_, wrong) = try await other.serve()
  #expect(await problem { _ = try await wrong.detail(of: "item-1") } == .noAnswer)
  // Neither of them is there.
  #expect(await problem { _ = try await source.detail(of: "item-9") } == .noAnswer)
}

@Test func eachProblemHasItsName() async throws {
  func problemOf(_ code: String, status: Int) async throws -> SourceProblem? {
    let body = Data(#"{"code":"\#(code)"}"#.utf8)
    let server = try await LocalServer { _ in .init(status: status, type: "application/problem+json", body: body) }
    let source = try connect(server)
    return await problem { _ = try await source.board() }
  }
  #expect(try await problemOf("unauthenticated", status: 401) == .signedOut)
  #expect(try await problemOf("client_too_old", status: 410) == .versionsDiffer)
  #expect(try await problemOf("access_denied", status: 404) == .gone)
  #expect(try await problemOf("login_unavailable", status: 503) == .noAnswer)
  let server = try await LocalServer { _ in .init(body: Data("{}".utf8)) }
  let source = try connect(server)
  #expect(await problem { _ = try await source.board() } == .noAnswer)
  let none = try #require(HTTPSource(address: server.address, project: "proj-1", logins: FixedLogin(kept: nil)))
  #expect(await problem { _ = try await none.board() } == .signedOut)
  server.stop()
  try await Task.sleep(for: .milliseconds(100))
  #expect(await problem { _ = try await source.board() } == .offline)
}

/// Why: whoever gets the login can do what the owner can.
@Test func theLoginGoesToTheFactoryAlone() async throws {
  let other = try await LocalServer { _ in .init(body: Data()) }
  let target = other.address.absoluteString
  let server = try await LocalServer { _ in .init(status: 302, location: target, body: Data()) }
  let source = try connect(server)
  #expect(await problem { _ = try await source.board() } == .noAnswer)
  #expect(other.questions.isEmpty)
  // Nor does the login of one factory go to another that somebody has set.
  let elsewhere = try #require(URL(string: "https://factory.example.com"))
  let foreign = FixedLogin(factory: elsewhere)
  let set = try #require(HTTPSource(address: other.address, project: "proj-1", logins: foreign))
  #expect(await problem { _ = try await set.board() } == .signedOut)
  #expect(other.questions.isEmpty)
  for address in ["http://factory.example.com", "https://me:word@factory.example.com", "ftp://127.0.0.1"] {
    #expect(try HTTPSource(address: #require(URL(string: address)), project: "p", logins: FixedLogin()) == nil)
  }
}

/// Why: a new login that can't be kept must leave the old one, or the device is signed out by a failure.
@Test func aLoginIsReplacedInOneStep() throws {
  let kept = Mutex<Data?>(nil)
  let isFull = Mutex(false)
  let calls = KeychainLogins.Calls(
    read: { _, found in
      guard let data = kept.withLock({ $0 }) else { return errSecItemNotFound }
      found?.pointee = data as CFData
      return errSecSuccess
    },
    add: { new, _ in
      if isFull.withLock({ $0 }) { return errSecDiskFull }
      kept.withLock { $0 = (new as NSDictionary)[kSecValueData] as? Data }
      return errSecSuccess
    },
    update: { _, new in
      if kept.withLock({ $0 }) == nil { return errSecItemNotFound }
      if isFull.withLock({ $0 }) { return errSecDiskFull }
      kept.withLock { $0 = (new as NSDictionary)[kSecValueData] as? Data }
      return errSecSuccess
    },
    delete: { _ in
      kept.withLock { $0 = nil }
      return errSecSuccess
    })
  let logins = KeychainLogins(service: "test", calls: calls)
  let factory = try #require(URL(string: "https://factory.example.com"))
  try logins.keep("made-up-1", for: factory)
  try logins.keep("made-up-2", for: factory)
  #expect(try logins.token(for: factory) == "made-up-2")
  isFull.withLock { $0 = true }
  #expect(throws: KeychainLogins.Failure.self) { try logins.keep("made-up-3", for: factory) }
  #expect(try logins.token(for: factory) == "made-up-2")
  try logins.forget(factory)
  #expect(try logins.token(for: factory) == nil)
}

/// Why: an ID with a slash could turn a read into another one.
@Test func aPathPartCanNotEndEarly() {
  #expect(segment("a/b?c#é") == "a%2Fb%3Fc%23%C3%A9")
}

/// Why: losing tracker source or backlog counts hides links, the no-tracker state, and remaining backlog tickets.
@Test func ticketQueuePreservesSourceAndBacklog() async throws {
  let oldData = try Example.data(Example.value("intake/TicketQueue/old-answer"))
  let noTrackerData = try Example.data(Example.value("intake/TicketQueue/no-tracker"))
  let useOld = Mutex(true)
  let server = try await LocalServer { _ in .init(body: useOld.withLock { $0 } ? oldData : noTrackerData) }
  let source = try connect(server)

  let withTracker = try await source.queue(.whenOld)
  #expect(withTracker.source == "linear")
  let answer = try #require(withTracker.answer)
  #expect(answer.backlogCount == 50)
  #expect(!answer.isBacklogComplete)

  useOld.withLock { $0 = false }
  let withoutTracker = try await source.queue(.whenOld)
  #expect(withoutTracker.source == nil && withoutTracker.answer == nil && !withoutTracker.isAsking)
}

/// The same reads against the repository's own API with made-up work, when its address is given. The login is one of
/// the fixed ones of that development server.
@Test(.enabled(if: ProcessInfo.processInfo.environment["FACTORY_TEST_API"] != nil))
func theRepositorysOwnServerIsUnderstood() async throws {
  let address = try #require(ProcessInfo.processInfo.environment["FACTORY_TEST_API"].flatMap(URL.init(string:)))
  let logins = FixedLogin(kept: "synthetic-alice")
  let source = try #require(HTTPSource(address: address, project: "proj-1", logins: logins))
  let board = try await source.board()
  #expect(!board.items.isEmpty && board.knowsAllApprovals)
  for approval in board.approvals {
    let card = try await source.approval(approval.id)
    #expect(card.digest == approval.digest && card.isPending)
    guard case .shown(let change) = card.change else {
      Issue.record("\(card.change)")
      continue
    }
    #expect(change.fileCount > 0)
  }
  #expect(try await source.detail(of: #require(board.items.first).id).usage != nil)
  #expect(try await source.queue(.whenOld).answer != nil)
}

/// A retry must not reveal the other read, even if its old answer arrives during the retry.
@MainActor @Test(arguments: ["work", "tickets", "inbox"])
func refusalInvalidatesBothScreens(_ refused: String) async throws {
  let answers = try World().answers()
  let tickets = try Example.data(Example.value("intake/TicketQueue/old-answer"))
  let phase = Mutex(0)
  let lateAnswer = DispatchSemaphore(value: 0), retryAnswer = DispatchSemaphore(value: 0)
  let (waiting, arrived) = AsyncStream.makeStream(of: Void.self)
  let server = try await LocalServer { path in
    let step = phase.withLock { $0 }
    let denies = path == "\(project)/\(refused)"
    if step == 1 && denies {
      let code = refused == "work" ? "unauthenticated" : "access_denied"
      return .init(status: 403, type: "application/problem+json", body: Data("{\"code\":\"\(code)\"}".utf8))
    }
    if (step == 1 && path.hasSuffix(refused == "tickets" ? "/work" : "/tickets")) || (step == 2 && denies) {
      arrived.yield()
      _ = (step == 1 ? lateAnswer : retryAnswer).wait(timeout: .now() + 5)
    }
    return path.hasSuffix("/tickets") ? .init(body: tickets) : answers[path].map { .init(body: $0) }
  }
  defer { server.stop() }
  let source = try connect(server)
  let board = ScreenController.board(source), queue = ScreenController.queue(source)
  await board.refresh()
  await queue.refresh()
  #expect(board.state.isFresh && queue.state.isFresh)
  func ask(_ refusedRead: Bool) async {
    if (refused == "tickets") == refusedRead { await queue.refresh() } else { await board.refresh() }
  }
  var pending = waiting.makeAsyncIterator()
  phase.withLock { $0 = 1 }
  let late = Task { await ask(false) }
  _ = await pending.next()
  await ask(true)
  let why: SourceProblem = refused == "work" ? .signedOut : .gone
  #expect(board.state == .failed(why) && queue.state == .failed(why))
  phase.withLock { $0 = 2 }
  let retry = Task { await ask(true) }
  _ = await pending.next()
  lateAnswer.signal()
  await late.value
  #expect(board.state == .failed(why) && queue.state == .failed(why))
  await ask(false)
  #expect(board.state == .failed(why) && queue.state == .failed(why))
  retryAnswer.signal()
  await retry.value
  #expect(board.state.isFresh && queue.state.isFresh)
}

/// Closing the last window that reads tickets must not leave the work screen waiting for a retry forever.
@MainActor @Test func boardRecoversAfterRefusedQueueCloses() async throws {
  var world = try World()
  world.others["\(project)/tickets"] = .init(
    status: 403, type: "application/problem+json", body: Data(#"{"code":"access_denied"}"#.utf8))
  let (server, source) = try await world.serve()
  defer { server.stop() }
  let board = ScreenController.board(source)
  var queue: ScreenController? = ScreenController.queue(source)
  await queue?.refresh()
  #expect(board.state == .failed(.gone))
  queue = nil
  #expect(board.state == .failed(.gone))
  await board.refresh()
  #expect(board.state.isFresh)
}

/// Why: what an agent will do stands in the ticket, so none of it may be missing, hidden or of another ticket.
@Test func aTicketIsReadWhole() async throws {
  var value = try Example.value("intake/TicketText/ticket")
  var text = try #require(value["answer"] as? [String: Any])
  text["description"] = "One\r\nTwo \u{202e}three"
  value["answer"] = text
  let whole = try Example.data(value)
  let server = try await LocalServer { path in
    path == "\(project)/tickets/EX-1" || path == "\(project)/tickets/EX-2" ? .init(body: whole) : nil
  }
  let source = try connect(server)
  guard case .text(let read) = try await source.text(of: "EX-1") else {
    Issue.record("No text")
    return
  }
  #expect(read.title == "Greet by name" && read.comments == ["Keep the old greeting when no name is given."])
  #expect(read.description.hasPrefix("One\nTwo ") && !read.description.contains("\u{202e}"))
  #expect(read.revision == text["revision"] as? String)
  await #expect(throws: SourceProblem.noAnswer) { try await source.text(of: "EX-2") }
}

/// Why: two tickets with one key ended the app when the board was drawn, and a start would be for either of them.
@Test func aKeyThatStandsTwiceIsNoAnswer() async throws {
  let answer = try #require(try JSONSerialization.jsonObject(with: queue(["LIB-7": "Greet by name"])) as? [String: Any])
  var known = try #require(answer["answer"] as? [String: Any])
  var list = try #require(known["list"] as? [String: Any])
  list["tickets"] = try #require(list["tickets"] as? [Any]) + #require(list["tickets"] as? [Any])
  known["list"] = list
  let body = try JSONSerialization.data(withJSONObject: answer.merging(["answer": known]) { $1 })
  let server = try await LocalServer { _ in .init(body: body) }
  defer { server.stop() }
  let source = try connect(server)
  #expect(await problem { _ = try await source.queue(.whenOld) } == .noAnswer)
}

/// A server with a new ticket state must never offer a start for it.
@Test func unknownTicketStateIsRejected() async throws {
  let body = Data("""
    {"projectId":"proj-1","source":"linear","asking":false,"answer":{"at":"2026-01-02T03:04:05.000Z",
     "list":{"complete":true,"backlog":{"count":0,"complete":true},"tickets":[{"key":"EX-2","title":"Read",
     "url":"https://linear.app/example/issue/EX-2","state":"future","priority":"high",
     "createdAt":"2026-01-02T03:04:05.000Z","ready":true,"dependsOn":[]}]}}}
    """.utf8)
  let server = try await LocalServer { _ in .init(body: body) }
  defer { server.stop() }
  let source = try connect(server)
  #expect(await problem { _ = try await source.queue(.whenOld) } == .noAnswer)
}
