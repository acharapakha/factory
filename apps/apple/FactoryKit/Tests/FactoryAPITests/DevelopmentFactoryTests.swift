#if os(macOS)
  import Foundation
  import Testing

  @testable import FactoryAPI
  @testable import FactoryModel

  /// The repository's own development API in a process of its own, with a clock and lost replies that this test sets.
  /// `FACTORY_TEST_ROOT` names the checkout that has it, with its packages installed. Its logins are fixed and made up.
  private final class DevelopmentFactory: Sendable {
    static let root = ProcessInfo.processInfo.environment["FACTORY_TEST_ROOT"]
    let address: URL
    private let process: Process
    private let orders: FileHandle
    private let answers: AsyncStream<String>

    init() async throws {
      // Its controls belong to the Node process that has started it, so a small one stands in between.
      let driver = """
        const child = require("node:child_process").spawn("bash", ["apps/api/tests/stand-in/start.sh"],
          { stdio: ["ignore", "inherit", "inherit", "ipc"] });
        child.on("message", () => console.log("changed"));
        child.on("exit", () => process.exit());
        require("node:readline").createInterface({ input: process.stdin })
          .on("line", (line) => child.send(JSON.parse(line))).on("close", () => child.kill());
        """
      let (process, input, output) = (Process(), Pipe(), Pipe())
      process.executableURL = URL(filePath: "/usr/bin/env")
      process.arguments = ["node", "-e", driver]
      process.currentDirectoryURL = URL(filePath: try #require(Self.root))
      (process.standardInput, process.standardOutput) = (input, output)
      try process.run()
      let (answers, answer) = AsyncStream.makeStream(of: String.self)
      Task.detached {
        defer { answer.finish() }
        do { for try await line in output.fileHandleForReading.bytes.lines { answer.yield(line) } } catch {}
      }
      var first: String?
      for await line in answers {
        first = line
        break
      }
      (self.process, orders, self.answers) = (process, input.fileHandleForWriting, answers)
      address = try #require(first.flatMap { URL(string: String($0.dropFirst("API ".count))) })
    }
    deinit { try? orders.close() }

    func tell(_ order: String) async throws {
      try orders.write(contentsOf: Data("\(order)\n".utf8))
      for await line in answers where line == "changed" { return }
    }
  }

  private struct FixedLogin: LoginStore {
    let login: String
    func token(for _: URL) -> String? { login }
    func keep(_: String, for _: URL) {}
    func forget(_: URL) {}
  }
  private func device(_ login: String, at factory: DevelopmentFactory, _ folder: URL? = nil) async throws -> HTTPSource {
    let transport = try #require(Transport(address: factory.address, logins: FixedLogin(login: login)))
    let project = try #require(try await HTTPSource.discover(transport).first)
    #expect(project.id == "proj-1")
    let own = URL.temporaryDirectory.appending(path: "commands-\(UUID().uuidString)", directoryHint: .isDirectory)
    return HTTPSource(transport, project, login: login, commandsIn: folder ?? own)
  }
  private let subject = FactoryDesk.Subject.approval("appr-2")
  @MainActor private func opened(_ source: HTTPSource) async throws -> (FactoryDesk, ApprovalController) {
    let desk = FactoryDesk(source)
    await desk.board.refresh()
    try #require(desk.open(subject))
    let screen = try #require(desk.approval("appr-2"))
    await screen.card.refresh()
    return (desk, screen)
  }
  /// Begins an approval, and gives its confirmation when the factory has said how it wants that.
  @MainActor private func asked(_ desk: FactoryDesk) async throws -> UUID {
    desk.confirm(.command(.approve), about: subject)
    let id = try #require(desk.confirmation?.id)
    let end = ContinuousClock.now + .seconds(20)
    while desk.confirmation?.readiness == .asking, ContinuousClock.now < end { try await Task.sleep(for: .milliseconds(5)) }
    #expect(desk.confirmation?.readiness == .ready(needsCode: false))
    desk.hasShownAll(id)
    return id
  }

  @Suite(.enabled(if: DevelopmentFactory.root != nil)) @MainActor struct DevelopmentFactoryTests {
    @Test func anApprovalGoesThrough() async throws {
      let factory = try await DevelopmentFactory()
      let source = try await device("synthetic-alice", at: factory)
      #expect(source.takes(.approve) && source.takes(.reject) && !source.takes(.cancel))
      let (desk, screen) = try await opened(source)
      await desk.carryOut(try await asked(desk))
      #expect(screen.standing == .decided)
      #expect(desk.board.state.value?.approvals.contains { $0.id == "appr-2" } == false)
    }

    @Test func aDroppedReplyIsSettledByTheNextStart() async throws {
      let factory = try await DevelopmentFactory()
      let folder = URL.temporaryDirectory.appending(path: "commands-\(UUID().uuidString)", directoryHint: .isDirectory)
      let source = try await device("synthetic-alice", at: factory, folder)
      let digest = try await source.approval("appr-2").digest
      let command = FactoryCommand(.approve("appr-2", digest: digest, code: nil))
      #expect(try await source.question(for: "appr-2", digest: digest) == .yes)
      try await factory.tell(#"{"dropReplyFor":"\#(command.id.uuidString.lowercased())"}"#)
      await #expect(throws: AnswerLost.self) { try await source.send(command) }

      let again = try await device("synthetic-alice", at: factory, folder)
      #expect(try await again.unsettled().map(\.id) == [command.id])
      let screen = CommandController(again)
      await screen.ask()
      guard case .done(let settled) = screen.state else {
        Issue.record("\(screen.state)")
        return
      }
      #expect(settled.id == command.id)
      // Another login of the same person: the digest of the real receipt has to be the noted one.
      let phone = try await device("synthetic-phone", at: factory, folder)
      let noted = try #require(try await phone.noted().others.first)
      #expect(try await phone.claim(noted.command, input: noted.input) == .done)
      #expect(try await phone.unsettled().map(\.id) == [command.id])
    }

    @Test func aConfirmationThatIsOverIsAskedForAgain() async throws {
      let factory = try await DevelopmentFactory()
      let (desk, screen) = try await opened(try await device("synthetic-alice", at: factory))
      let id = try await asked(desk)
      let later = Int((Date.now.timeIntervalSince1970 + 6 * 60) * 1_000)
      try await factory.tell(#"{"now":\#(later)}"#)
      await desk.carryOut(id)
      guard case .refused(_, .confirmationOver) = screen.command.state else {
        Issue.record("\(screen.command.state)")
        return
      }
      await screen.command.dismiss()
      #expect(screen.standing == .open)
      await desk.carryOut(try await asked(desk))
      #expect(screen.standing == .decided)
    }

    @Test func ofTwoDevicesOneDecides() async throws {
      let factory = try await DevelopmentFactory()
      let (macDesk, mac) = try await opened(try await device("synthetic-alice", at: factory))
      let (phoneDesk, phone) = try await opened(try await device("synthetic-phone", at: factory))
      let (one, two) = (try await asked(macDesk), try await asked(phoneDesk))
      async let first = macDesk.carryOut(one)
      async let second = phoneDesk.carryOut(two)
      _ = await (first, second)
      let ends = [mac.command.state, phone.command.state]
      #expect(ends.count { if case .done = $0 { true } else { false } } == 1)
      #expect(ends.count { if case .refused(_, .decidedElsewhere) = $0 { true } else { false } } == 1)
    }
  }
#endif
