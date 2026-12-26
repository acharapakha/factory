import FactoryModel
import Foundation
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
  func token() throws -> String? { kept }
  func keep(_: String) throws {}
  func forget() throws {}
}

private let project = "/v1/projects/proj-1"

/// A factory with the contract's examples: two items, and one request that waits for the second.
private struct World {
  var approval: [String: Any]
  var mark: [String: Any]
  var evidence: [String: Any]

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
    page["entries"] = [entry]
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
    let answers = try answers()
    let server = try await LocalServer { path in answers[path].map { .init(body: $0) } }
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
  try check(Wire.TicketQueue.self, "intake/TicketQueue")
  try check(Wire.SpendRollup.self, "usage/SpendRollup")
  try check(Wire.DeskPage.self, "human-desk/DeskPage")
  try check(Wire.DeskBody.self, "human-desk/DeskBody")
  try check(Wire.DeskEvidence.self, "human-desk/DeskEvidence")
  try check(Wire.ApprovalView.self, "human-desk/ApprovalView")
  try check(Wire.ApprovalMark.self, "human-desk/ApprovalMark")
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

/// Why: the owner would approve something else than they read.
@Test func onlyTheChangeOfTheRequestIsShown() async throws {
  var world = try World()
  let (_, right) = try await world.serve()
  guard case .shown(let change) = try await right.approval("appr-1").change else {
    Issue.record("The change is not shown")
    return
  }
  #expect(change.lines.map(\.text) == ["hi"])
  world.evidence["bytes"] = Data("ho".utf8).base64EncodedString()
  let (_, wrong) = try await world.serve()
  #expect(try await wrong.approval("appr-1").change == .differs)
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
  for address in ["http://factory.example.com", "https://me:word@factory.example.com", "ftp://127.0.0.1"] {
    #expect(try HTTPSource(address: #require(URL(string: address)), project: "p", logins: FixedLogin()) == nil)
  }
}

/// Why: an ID with a slash could turn a read into another one.
@Test func aPathPartCanNotEndEarly() {
  #expect(segment("a/b?c#é") == "a%2Fb%3Fc%23%C3%A9")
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
    #expect(!change.files.isEmpty)
  }
  #expect(try await source.detail(of: #require(board.items.first).id).usage != nil)
  #expect(try await source.queue(.whenOld).answer != nil)
}
