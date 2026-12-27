@testable import FactoryModel
import Foundation
import Synchronization
import Testing

@testable import FactoryAPI

#if os(macOS)
  import AppKit
#else
  import UIKit
#endif
import FactoryEntry
import SwiftUI

/// Keeps logins in memory. It can refuse to, like a Mac app without a team.
private final class MemoryLogins: LoginStore {
  struct Full: Error {}
  let keepsForever = Mutex(false)
  /// Runs while a login is being removed.
  let removing = Mutex<(@Sendable () -> Void)?>(nil)
  let kept = Mutex<[URL: String]>([:])
  let refuses: Bool
  init(refuses: Bool = false) { self.refuses = refuses }
  func token(for factory: URL) -> String? {
    #expect(!Thread.isMainThread)
    return kept.withLock { $0[factory] }
  }
  func keep(_ token: String, for factory: URL) throws {
    #expect(!Thread.isMainThread)
    if refuses { throw Full() }
    kept.withLock { $0[factory] = token }
  }
  func forget(_ factory: URL) throws {
    #expect(!Thread.isMainThread)
    removing.withLock { $0 }?()
    if keepsForever.withLock({ $0 }) { throw Full() }
    kept.withLock { $0[factory] = nil }
  }
}

/// A factory that knows its logins and shows a receipt only to whoever sent the command.
private final class Gate: Sendable {
  struct World {
    var people = ["made-up-1": "alice"]
    var projects = ["proj-1"]
    /// Paths that get no answer for now.
    var holds: String?
    /// The digest of each command, for each person. Two people can have one with the same ID.
    var sent: [String: [String: String]] = [:]
    /// How far each command is. Without that there is no receipt.
    var disposition: String?
    var hasNoReceipt: Set<String> = []
    /// What a command is, when it is no start.
    var kinds: [String: FactoryCommand.Kind] = [:]
    /// Receipts can't be read for now.
    var isBroken = false
  }
  let world = Mutex(World())
  func set(_ change: (inout World) -> Void) { world.withLock { change(&$0) } }

  func serve() async throws -> LocalServer {
    let versions = #"{"bootstrap":1,"families":[{"family":"public","majors":[1],"current":1,"deprecated":[]}]}"#
    return try await LocalServer(whole: true) { [self] question in
      func problem(_ code: String, _ status: Int) -> LocalServer.Answer {
        .init(status: status, type: "application/problem+json", body: Data(#"{"code":"\#(code)"}"#.utf8))
      }
      func answer(_ json: String) -> LocalServer.Answer { .init(body: Data(json.utf8)) }
      while world.withLock({ $0.holds.map(question.path.contains) == true }) { Thread.sleep(forTimeInterval: 0.005) }
      let known = world.withLock { $0.people }.first { question.head.contains("Bearer \($0.key)\r\n") }
      guard let person = known?.value else { return problem("unauthenticated", 401) }
      if question.path == "/v1/capabilities" {
        let ids = world.withLock { $0.projects }.map { "\"\($0)\"" }.joined(separator: ",")
        return answer(#"{"versions":\#(versions),"authorizedChoices":[\#(ids)],"operations":[]}"#)
      }
      let parts = question.path.split(separator: "/").map(String.init)
      if parts.last == "capabilities" {
        let id = parts[2]
        return answer(
          #"{"projectId":"\#(id)","name":"Name of \#(id)","versions":\#(versions),"operations":["SubmitIntake","GetTicket","GetTicketQueue","GetCommand"],"channels":[]}"#)
      }
      if parts.last == "tickets" { return (try? queue(change: ["projectId": parts[2]])).map { .init(body: $0) } }
      if let sent = question.json, let id = sent["commandId"] as? String,
        let ticket = (sent["payload"] as? NSDictionary)?["ticketRef"] as? String
      {
        let input = #"{"operationName":"SubmitIntake","payload":{"ticketRef":"\#(ticket)"},"preconditions":{"expectedRevision":"\#(textRevision)"},"target":"\#(ticket)"}"#
        set { $0.sent[person, default: [:]][id] = HTTPSource.digest(Data(input.utf8)) }
      }
      guard parts.contains("commands"), let id = parts.last else { return LocalServer.Answer.none }
      let world = world.withLock { $0 }
      if world.isBroken { return problem("internal", 503) }
      guard let input = world.sent[person]?[id], !world.hasNoReceipt.contains(id), let disposition = world.disposition,
        let receipt = try? example(
          "commands/CommandReceipt/applied",
          [
            "projectId": parts[2], "commandId": id, "operationName": (world.kinds[id] ?? .start).operations[0],
            "disposition": disposition, "originalSchemaId": (world.kinds[id] ?? .start).schema,
            "normalizedInputDigest": input,
          ])
      else { return problem("access_denied", 404) }
      return .init(body: receipt)
    }
  }
}

/// One device with the app on it. The session's loop runs from the start of the app to its end, as in the app.
@MainActor private final class Device {
  let logins: MemoryLogins
  let settings: UserDefaults
  let folder = URL.temporaryDirectory.appending(path: "session-\(UUID().uuidString)", directoryHint: .isDirectory)
  private let suite = "session-\(UUID().uuidString)"
  private var running: [Task<Void, Never>] = []
  init(_ logins: MemoryLogins = MemoryLogins()) throws {
    self.logins = logins
    settings = try #require(UserDefaults(suiteName: suite))
  }
  func clear() {
    running.forEach { $0.cancel() }
    settings.removePersistentDomain(forName: suite)
  }
  /// The app with two windows, once there is something to show.
  func start() async -> FactorySession {
    running.forEach { $0.cancel() }
    let session = FactorySession(logins: logins, settings: settings, folder: folder, askEvery: .milliseconds(10))
    running = [Task { await session.run() }, Task { await session.run() }]
    await until { if case .opening = session.state { false } else { true } }
    return session
  }
  var notes: [URL] {
    let all = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? []
    return all.filter { $0.pathExtension == "json" }
  }
}
@MainActor private func until(_ isSo: @MainActor () async throws -> Bool) async rethrows {
  for _ in 0..<500 {
    if try await isSo() { return }
    try? await Task.sleep(for: .milliseconds(10))
  }
  Issue.record("It never came")
}
@MainActor private func desk(_ session: FactorySession) -> FactoryDesk? {
  if case .open(let desk) = session.state { desk } else { nil }
}
@MainActor private func source(_ session: FactorySession) -> HTTPSource? { desk(session)?.source as? HTTPSource }

@MainActor @Test func aLoginIsPastedOnceAndEndsWithTheSignOut() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  guard case .signedOut(nil) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  await session.signIn(address: "http://factory.example.com", login: "made-up-1")
  if case .signedOut(.address) = session.state {} else { Issue.record("\(session.state)") }
  await session.signIn(address: server.address.absoluteString, login: "two words")
  if case .signedOut(.login) = session.state {} else { Issue.record("\(session.state)") }
  // Why: a login that the factory refuses must not take the place of anything.
  await session.signIn(address: server.address.absoluteString, login: "wrong")
  if case .signedOut(.source(.signedOut)) = session.state {} else { Issue.record("\(session.state)") }
  #expect(device.logins.kept.withLock { $0.isEmpty })

  await session.signIn(address: " \(server.address.absoluteString)/ ", login: "made-up-1\n")
  #expect(source(session)?.takes(.start) == true && session.keepsLogin)
  let next = await device.start()
  let open = try #require(source(next))

  await #expect(throws: AnswerLost.self) { try await open.send(FactoryCommand(start)) }
  #expect(device.notes.count == 1)
  #expect(await next.signOut())
  #expect(device.notes.isEmpty)
  #expect(device.logins.kept.withLock { $0.isEmpty })
  // Why: a screen that is still there must not go on with a login that the owner has ended.
  await #expect(throws: SourceProblem.signedOut) { try await open.board() }
  if case .signedOut(nil) = await device.start().state {} else { Issue.record("Still signed in") }
}

/// Why: a factory takes longer to answer than the loop waits, and a sign-in must not end because of that.
@MainActor @Test func theLoopLeavesASignInAlone() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  gate.set { $0.holds = "capabilities" }
  async let signingIn: Void = session.signIn(address: server.address.absoluteString, login: "made-up-1")
  await until { !server.questions.isEmpty }
  try await Task.sleep(for: .milliseconds(100))
  if case .entering = session.state {} else { Issue.record("\(session.state)") }
  gate.set { $0.holds = nil }
  await signingIn
  #expect(source(session) != nil)
}

/// Why: whoever goes on without knowing about the last command could do the same thing twice.
@MainActor @Test func anUnsettledCommandStandsBeforeTheScreens() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(start)
  _ = try? await source(session)?.send(command)

  let next = await device.start()
  guard case .unsettled(let found, .notKnown) = next.state, found.id == command.id else {
    Issue.record("\(next.state)")
    return
  }
  // The loop is just asking once more. What it brings then is no longer wanted.
  gate.set { $0.holds = "/commands/" }
  let before = server.questions.count
  await until { server.questions.count > before }
  #expect(await next.giveUp(found.id, signIn: next.signInID))
  gate.set { $0.holds = nil }
  for _ in 0..<30 {
    #expect(source(next) != nil)
    try await Task.sleep(for: .milliseconds(2))
  }
  #expect(device.notes.isEmpty)
  #expect(server.questions.filter { $0.head.hasPrefix("POST") }.count == 1)
}

/// Why: the command or the sign-in can change between a tap and the task it starts.
@MainActor @Test func stopAskingAppliesOnlyToTheNoticeShown() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  func enter() async { await session.signIn(address: server.address.absoluteString, login: "made-up-1") }
  await enter()
  let (first, second) = (FactoryCommand(start), FactoryCommand(nextStart))
  _ = try? await source(session)?.send(first)
  _ = try? await source(session)?.send(second)
  await enter()
  let old = session.signInID
  await enter()
  _ = await session.giveUp(first.id, signIn: old)
  #expect(device.notes.count == 2)
  gate.set { ($0.disposition, $0.hasNoReceipt) = ("applied", [second.id.wire]) }
  await until { if case .unsettled(let command, _) = session.state { command.id == second.id } else { false } }
  _ = await session.giveUp(first.id, signIn: session.signInID)
  #expect(device.notes.count == 2)
}

/// Why: a refusal, or an end that came late, would otherwise be known to nobody.
@MainActor @Test func theEndOfACommandFromBeforeIsShownOnce() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(start)
  _ = try? await source(session)?.send(command)

  gate.set { $0.disposition = "applied" }
  let next = await device.start()
  await until { source(next) != nil }
  #expect(next.ends.map(\.command.id) == [command.id] && next.ends.map(\.answer) == [.done])
  // An app that ends before the owner has seen it shows it again.
  let again = await device.start()
  #expect(again.ends.map(\.command.id) == [command.id] && source(again) != nil)
  await again.seen(command.id)
  #expect(again.ends.isEmpty && device.notes.isEmpty)
  #expect(await device.start().ends.isEmpty)
}

/// Why: what is under way from before has no page. When its receipt couldn't be read later, nothing led to it any more.
@MainActor @Test func whatIsUnderWayFromBeforeStaysInReach() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(start)
  _ = try? await source(session)?.send(command)
  gate.set { $0.disposition = "accepted" }
  let next = await device.start()
  let desk = try #require(desk(next))
  func controller() -> CommandController? { desk.command(start.subject) }
  let noted = FactoryCommand(.start("LIB-7", seen: nil, revision: nil), id: command.id)
  #expect(desk.outstanding == [start.subject] && controller()?.state.isUnsettled == true)
  // Neither a factory that gives no answer nor one that has lost it takes it away.
  gate.set { $0.isBroken = true }
  await desk.follow()
  #expect(desk.outstanding == [start.subject])
  // What the factory has accepted stays so, and the page has to say that the last question told nothing.
  #expect(controller()?.state == .accepted(noted, unresolved: .notAsked(.noAnswer)))
  gate.set { ($0.isBroken, $0.hasNoReceipt) = (false, [command.id.wire]) }
  await desk.follow()
  #expect(desk.outstanding == [start.subject] && device.notes.count == 1)
  #expect(controller()?.state == .accepted(noted, unresolved: .notKnown))
  gate.set { ($0.hasNoReceipt, $0.disposition) = ([], "applied") }
  await desk.follow()
  guard case .done(let done) = controller()?.state, done.id == command.id else {
    Issue.record("\(String(describing: controller()?.state))")
    return
  }
  await controller()?.dismiss()
  await until { device.notes.isEmpty }
  #expect(desk.outstanding.isEmpty && next.ends.isEmpty)
}

/// Why: the factory no longer lists what is approved. After the OK nothing else would lead to it.
@MainActor @Test func anApprovalFromBeforeStaysOnTheDesk() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let digest = Digest("sha256:" + String(repeating: "a", count: 64))
  let command = FactoryCommand(.approve("appr-1", digest: digest, code: nil))
  let notes = SavedCommands(in: device.folder, factory: server.address, project: "proj-1", login: "made-up-1")
  try notes.keep(command, input: digest.rawValue)
  gate.set {
    ($0.disposition, $0.kinds) = ("applied", [command.id.wire: .approve])
    $0.sent["alice"] = [command.id.wire: digest.rawValue]
  }
  let next = await device.start()
  #expect(next.shownEnd?.command.id == command.id && next.shownEnd?.answer == .done)
  await next.seen(command.id)
  #expect(device.notes.isEmpty && next.ends.isEmpty)
  let desk = try #require(desk(next))
  #expect(desk.approval("appr-1")?.digest == digest && desk.approval("appr-1")?.end == .approved)
}

/// Why: a result that the desk shows would else stand above the screens a second time.
@MainActor @Test func whatTheDeskHoldsIsNotShownTwice() async throws {
  let gate = Gate()
  gate.set { $0.disposition = "applied" }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let desk = try #require(desk(session))
  #expect(desk.open(start.subject))
  await desk.command(start.subject)?.send(start)
  await desk.follow()
  guard case .done(let command) = desk.command(start.subject)?.state else {
    Issue.record("\(String(describing: desk.command(start.subject)?.state))")
    return
  }
  // The session has looked for commands that nobody asks about more than once by then.
  let source = try #require(source(session))
  try await until { try await source.unattended().map(\.id) == [command.id] }
  try await Task.sleep(for: .milliseconds(100))
  #expect(session.ends.isEmpty && desk.outstanding == [start.subject])
}

/// Why: a different person must neither see nor drop what was sent, and the same one with a new login has to go on.
@MainActor @Test func whatWasSentBelongsToWhoSentIt() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device(MemoryLogins(refuses: true))
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  // It works until the app ends, and says that it doesn't last.
  let open = try #require(source(session))
  #expect(!session.keepsLogin)
  _ = try? await open.send(FactoryCommand(start))
  gate.set { ($0.people, $0.disposition) = (["bobs": "bob", "made-up-2": "alice"], "applied") }
  _ = try? await open.board()
  await until { if case .signedOut(.source(.signedOut)) = session.state { true } else { false } }

  await session.signIn(address: session.address, login: "bobs")
  guard case .unclear(0, 1) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  // A receipt of Bob's own under the same ID is about something else.
  let other = String(try #require(device.notes.first).deletingPathExtension().lastPathComponent)
  gate.set { $0.sent["bob"] = [other: "sha256:" + String(repeating: "0", count: 64)] }
  await session.signIn(address: session.address, login: "bobs")
  if case .unclear(0, 1) = session.state {} else { Issue.record("\(session.state)") }

  #expect(await session.giveUp(nil, signIn: session.signInID))
  let bobs = try #require(source(session))
  #expect(try await bobs.unsettled() == [] && session.ends.isEmpty)
  // Perhaps it is the same person after all, so the same thing is not sent twice.
  #expect(try await bobs.send(FactoryCommand(start)) == .refused(.earlierUnsettled))
  #expect(await session.signOut())
  #expect(device.notes.count == 1)

  await session.signIn(address: server.address.absoluteString, login: "made-up-2")
  #expect(source(session) != nil && session.ends.count == 1)
}

/// Why: sign-out can finish while the factory is still answering about an earlier login.
@MainActor @Test func aLateReceiptCannotTakeOverANoteAfterSignOut() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  let old = SavedCommands(in: device.folder, factory: server.address, project: "proj-1", login: "earlier")
  let command = FactoryCommand(start)
  let input = "sha256:" + String(repeating: "a", count: 64)
  try old.keep(command, input: input)
  gate.set {
    $0.sent["alice"] = [command.id.wire: input]
    ($0.disposition, $0.holds) = ("applied", "/commands/")
  }
  async let entering: Void = session.signIn(address: server.address.absoluteString, login: "made-up-1")
  await until { server.questions.last?.path.contains(command.id.wire) == true }
  #expect(await session.signOut())
  gate.set { $0.holds = nil }
  await entering
  #expect(try old.all().own.map(\.id) == [command.id])
}

/// Why: a factory that stumbles once must not turn a command of the same person into one of somebody else.
@MainActor @Test func aRenewedLoginWaitsForTheReceipt() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  _ = try? await source(session)?.send(FactoryCommand(start))
  gate.set { ($0.people, $0.disposition, $0.isBroken) = (["made-up-2": "alice"], "accepted", true) }
  let next = await device.start()
  await next.signIn(address: server.address.absoluteString, login: "made-up-2")
  if case .waiting = next.state {} else { Issue.record("\(next.state)") }
  gate.set { $0.isBroken = false }
  await until { source(next) != nil }
  #expect(try await source(next)?.send(FactoryCommand(start)) == .refused(.earlierUnsettled))
  #expect(server.questions.filter { $0.head.hasPrefix("POST") }.count == 1)
}

/// A renewed login that wants to send what the earlier one has sent, of two notes.
@MainActor private func renewed(_ gate: Gate, _ device: Device, _ server: LocalServer) async -> FactorySession {
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  _ = try? await source(session)?.send(FactoryCommand(start))
  _ = try? await source(session)?.send(FactoryCommand(nextStart))
  gate.set { $0.people = ["made-up-2": "alice"] }
  let next = await device.start()
  await next.signIn(address: server.address.absoluteString, login: "made-up-2")
  _ = await next.giveUp(nil, signIn: next.signInID)
  try? await Task.sleep(for: .milliseconds(150))
  return next
}

/// Why: a command that never arrived has no receipt, ever, and would forbid the same thing on this device for good.
@MainActor @Test func aCheckedCommandCanBeSentAgain() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await renewed(gate, device, server)
  func posts() -> Int { server.questions.filter { $0.head.hasPrefix("POST") }.count }
  let open = try #require(source(session))
  #expect(try await open.send(FactoryCommand(start)) == .refused(.earlierUnsettled))
  await until { session.stuck?.action.subject == start.subject }
  let first = try #require(session.stuck?.id)
  _ = try await open.send(FactoryCommand(nextStart))
  await until { session.stuck?.action.subject == nextStart.subject }
  _ = await session.answerStuck(first, signIn: session.signInID, sendAgain: true)
  #expect(session.stuck?.action.subject == nextStart.subject && device.notes.count == 2)
  _ = try await open.send(FactoryCommand(start))
  await until { session.stuck?.id == first }
  #expect(await session.answerStuck(try #require(session.stuck?.id), signIn: session.signInID, sendAgain: true) == nil)
  #expect(session.stuck == nil && posts() == 2)
  #expect(try await open.noted().others.map(\.command.action) == [.start("LIB-8", seen: nil, revision: nil)])
  _ = try? await open.send(FactoryCommand(start))
  #expect(posts() == 3)
}

/// Why: who sends again while the first one's end can still be learned may do it twice for nothing.
@MainActor @Test func nothingIsSentAgainWhileItsEndCanBeLearned() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await renewed(gate, device, server)
  let open = try #require(source(session))
  gate.set { $0.isBroken = true }
  #expect(try await open.send(FactoryCommand(start)) == .refused(.earlierUnsettled))
  try await Task.sleep(for: .milliseconds(30))
  #expect(session.stuck == nil)
  gate.set { $0.isBroken = false }
  _ = try await open.send(FactoryCommand(start))
  await until { session.stuck != nil }
  // Why: without an answer nothing was dropped, and a question that went away looked as if it had been.
  gate.set { $0.isBroken = true }
  #expect(await session.answerStuck(try #require(session.stuck?.id), signIn: session.signInID, sendAgain: true) != nil)
  #expect(session.stuck != nil && device.notes.count == 2)
  gate.set { $0.isBroken = false }
  // The receipt comes after all, between the offer and the answer: the note stays, and its end is shown.
  gate.set { $0.disposition = "applied" }
  #expect(await session.answerStuck(try #require(session.stuck?.id), signIn: session.signInID, sendAgain: true) == nil)
  #expect(device.notes.count == 2)
  await until { session.ends.first?.command.action.subject == start.subject }
  #expect(try await open.send(FactoryCommand(nextStart)) == .refused(.earlierUnsettled))
  try await Task.sleep(for: .milliseconds(30))
  #expect(session.stuck == nil)
}

/// Why: the banner of one person's command must not stand over the sign-in of the next.
@MainActor @Test func whatHasEndedLeavesWithTheLogin() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let (first, second) = (FactoryCommand(start), FactoryCommand(nextStart))
  _ = try? await source(session)?.send(first)
  _ = try? await source(session)?.send(second)
  gate.set { ($0.disposition, $0.hasNoReceipt) = ("applied", [second.id.wire]) }
  let next = await device.start()
  guard case .unsettled(let found, _) = next.state, found.id == second.id else {
    Issue.record("\(next.state)")
    return
  }
  #expect(next.ends.map(\.command.id) == [first.id])
  // Its note is all that the screens know of it, so it can't be put away before there are any.
  #expect(next.shownEnd == nil)
  let folder = try #require(device.notes.first).deletingLastPathComponent().path()
  gate.set { $0.people = [:] }
  try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: folder)
  await until { if case .signedOut = next.state { true } else { false } }
  try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
  #expect(next.ends.isEmpty && device.notes.count == 2)
}

/// Why: two windows show the same end, and both can be answered before either has changed.
@MainActor @Test func anOKIsForOneEndOnly() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let (first, second) = (FactoryCommand(start), FactoryCommand(nextStart))
  _ = try? await source(session)?.send(first)
  _ = try? await source(session)?.send(second)
  gate.set { $0.disposition = "applied" }
  let next = await device.start()
  async let one: Void = next.seen(first.id)
  async let two: Void = next.seen(first.id)
  _ = await (one, two)
  #expect(next.ends.map(\.command.id) == [second.id] && device.notes.count == 1)
  // Why: an end whose note stays comes back as a new one at the next start, so it can't be called read.
  let folder = try #require(device.notes.first).deletingLastPathComponent().path()
  try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder)
  await next.seen(second.id)
  #expect(next.ends.map(\.command.id) == [second.id] && next.stuckEnd == second.id)
  try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
  await next.seen(second.id)
  #expect(next.ends.isEmpty && next.stuckEnd == nil && device.notes.isEmpty)
}

/// Why: of two windows that send the same at once, only one may.
@MainActor @Test func twoWindowsSendOnce() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let open = try #require(source(session))
  let windows = [CommandController(open), CommandController(open)]
  async let one: Void = windows[0].send(start)
  async let two: Void = windows[1].send(start)
  _ = await (one, two)
  #expect(server.questions.filter { $0.head.hasPrefix("POST") }.count == 1)
}

/// Why: an owner who can't go on must be able to leave, and has to know when that failed.
@MainActor @Test func everyPageBeforeTheScreensCanBeLeft() async throws {
  let gate = Gate()
  gate.set { $0.projects = ["proj-1", "proj-2"] }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  func signIn() async { await session.signIn(address: server.address.absoluteString, login: "made-up-1") }
  await signIn()
  if case .choosing = session.state {} else { Issue.record("\(session.state)") }
  #expect(await session.signOut())

  gate.set { $0.projects = ["proj-1"] }
  await signIn()
  _ = try? await source(session)?.send(FactoryCommand(start))
  await signIn()
  guard case .unsettled(let found, _) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  device.logins.keepsForever.withLock { $0 = true }
  #expect(await !session.signOut())
  if case .unsettled = session.state {} else { Issue.record("\(session.state)") }
  #expect(device.notes.count == 1)
  let folder = try #require(device.notes.first).deletingLastPathComponent().path()
  try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder)
  #expect(await !session.giveUp(found.id, signIn: session.signInID))
  try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
  device.logins.keepsForever.withLock { $0 = false }
  #expect(await session.signOut())
  if case .signedOut(nil) = session.state {} else { Issue.record("\(session.state)") }
  #expect(device.notes.isEmpty)
}

/// Why: the login was gone, but its page stayed, and the app said that the sign-out was done.
@MainActor @Test(.timeLimit(.minutes(1))) func aCheckDuringTheSignOutDoesNotKeepThePage() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  _ = try? await source(session)?.send(FactoryCommand(start))
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  guard case .unsettled = session.state else {
    Issue.record("\(session.state)")
    return
  }
  let isRemoving = Mutex(false)
  let goOn = DispatchSemaphore(value: 0)
  device.logins.removing.withLock {
    $0 = {
      isRemoving.withLock { $0 = true }
      goOn.wait()
    }
  }
  async let isOut = session.signOut()
  await until { isRemoving.withLock { $0 } }
  await session.ask()
  goOn.signal()
  #expect(await isOut)
  if case .signedOut(nil) = session.state {} else { Issue.record("\(session.state)") }
}

/// Why: a file that this app can't read may stand for something that was done.
@MainActor @Test func anUnreadableNoteIsShownAndKept() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  _ = try? await source(session)?.send(FactoryCommand(start))
  try Data("?".utf8).write(to: #require(device.notes.first))
  let next = await device.start()
  guard case .unclear(1, 0) = next.state else {
    Issue.record("\(next.state)")
    return
  }
  #expect(await next.giveUp(nil, signIn: next.signInID))
  #expect(source(next) != nil && device.notes.count == 1)
}

@MainActor @Test func oneOfSeveralProjectsIsChosenOnce() async throws {
  let gate = Gate()
  gate.set { $0.projects = ["proj-1", "proj-2"] }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  guard case .choosing(let projects) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  #expect(projects.map(\.name) == ["Name of proj-1", "Name of proj-2"])
  await session.choose(projects[1])
  #expect(source(session)?.project == "proj-2")
  #expect(source(await device.start())?.project == "proj-2")
}

/// Why: what an old question brings must not undo what the owner has chosen since.
@MainActor @Test func aLateAnswerChangesNothing() async throws {
  let gate = Gate()
  gate.set { $0.projects = ["proj-1", "proj-2"] }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  guard case .choosing(let projects) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  // The first choice has a command to ask about, and the answer takes its time.
  await session.choose(projects[0])
  let old = try #require(source(session))
  _ = try? await old.send(FactoryCommand(start))
  device.settings.removeObject(forKey: "factoryProject")
  let next = await device.start()
  gate.set { $0.holds = "/commands/" }
  async let first: Void = next.choose(projects[0])
  await until { server.questions.last?.path.contains("/commands/") == true }
  await next.choose(projects[1])
  if case .entering = next.state {} else { Issue.record("\(next.state)") }

  // Another login takes over while the old one's question is on its way, and that is then refused.
  #expect(await next.signOut())
  gate.set { $0.people = ["made-up-2": "alice"] }
  await next.signIn(address: server.address.absoluteString, login: "made-up-2")
  guard case .choosing = next.state else {
    Issue.record("\(next.state)")
    return
  }
  await next.choose(projects[1])
  gate.set { $0.holds = nil }
  await first
  _ = try? await old.board()
  try await Task.sleep(for: .milliseconds(50))
  #expect(source(next)?.project == "proj-2")
}

#if os(macOS)
  /// Marks where the screens are.
  private struct Below: NSViewRepresentable {
    final class Mark: NSView {}
    func makeNSView(context: Context) -> Mark { Mark() }
    func updateNSView(_: Mark, context: Context) {}
  }
#else
  private struct Below: UIViewRepresentable {
    final class Mark: UIView {}
    func makeUIView(context: Context) -> Mark { Mark() }
    func updateUIView(_: Mark, context: Context) {}
  }
#endif

/// Why: in the largest words these notices are higher than a phone on its side, and their buttons are the only way on.
@MainActor @Test func whatStandsAboveTheScreensScrollsWithItsButtons() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let stuck = await renewed(gate, device, server)
  _ = try await source(stuck)?.send(FactoryCommand(start))
  await until { stuck.stuck != nil }
  /// The window is never on the screen. The last value is the height that a notch and a home bar leave free.
  func look(_ session: FactorySession, _ text: DynamicTypeSize, _ size: CGSize) async throws -> (Bool?, CGRect, CGFloat) {
    let root = FactoryGate(session) { _ in Below() }.environment(\.dynamicTypeSize, text)
    #if os(macOS)
      let window = NSWindow(
        contentRect: CGRect(origin: .zero, size: size), styleMask: [.borderless], backing: .buffered, defer: false)
      window.isReleasedWhenClosed = false
      let host = NSHostingView(rootView: root)
      host.sizingOptions = []
      window.contentView = host
      window.setContentSize(size)
      func all(_ view: NSView) -> [NSView] { [view] + view.subviews.flatMap(all) }
      await until {
        host.layoutSubtreeIfNeeded()
        return all(host).contains { $0 is Below.Mark && $0.frame.height > 0 }
      }
      let views = all(host)
      let below = try #require(views.first { $0 is Below.Mark })
      defer { window.close() }
      let free = size.height
      let scrolls = views.compactMap { $0 as? NSScrollView }.first.map {
        ($0.documentView?.frame.height ?? 0) > $0.contentView.bounds.height && $0.contentView.bounds.height > size.height * 0.3
      }
    #else
      let controller = UIHostingController(rootView: root)
      let window = UIWindow(frame: CGRect(origin: .zero, size: size))
      window.rootViewController = controller
      window.isHidden = false
      defer { window.isHidden = true }
      let host = controller.view!
      func all(_ view: UIView) -> [UIView] { [view] + view.subviews.flatMap(all) }
      await until {
        host.layoutIfNeeded()
        return all(host).contains { $0 is Below.Mark && $0.frame.height > 0 }
      }
      let views = all(host)
      let below = try #require(views.first { $0 is Below.Mark })
      let free = size.height - host.safeAreaInsets.top - host.safeAreaInsets.bottom
      let scrolls = views.compactMap { $0 as? UIScrollView }.first.map {
        $0.contentSize.height > $0.bounds.height && $0.bounds.height > size.height * 0.3
      }
    #endif
    return (scrolls, below.convert(below.bounds, to: host), free)
  }
  let size = CGSize(width: 700, height: 340)
  let (scroll, below, free) = try await look(stuck, .accessibility5, size)
  #expect(scroll == true)
  #expect(below.height > free * 0.4)

  // Without a notice the screens have it all.
  #expect(await stuck.answerStuck(try #require(stuck.stuck?.id), signIn: stuck.signInID, sendAgain: false) == nil)
  let alone = try await look(stuck, .accessibility5, size)
  #expect(abs(alone.1.height - alone.2) < 1)

  // The same for what has ended.
  gate.set { $0.disposition = "applied" }
  let ended = await device.start()
  await until { ended.shownEnd != nil }
  #expect(try await look(ended, .accessibility5, CGSize(width: 320, height: 200)).0 == true)
  #expect(try await look(ended, .large, size).0 == nil)
}
