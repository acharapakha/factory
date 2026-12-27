import FactoryModel
import Foundation
import Observation
import Synchronization

/// Which factory this app is signed in to, from its start to a source that the screens can use. There is one for the
/// whole app, shared by all windows: it owns the login and the commands of which no end is known.
@MainActor @Observable
public final class FactorySession {
  public enum State: Sendable {
    case opening
    /// The owner has just signed in or chosen, and the factory is asked. The loop leaves this alone.
    case entering
    /// The owner has to give an address and a login.
    case signedOut(SignInProblem?)
    /// The login is there, but the factory or this device can't be asked yet. It is tried again.
    case waiting(SourceProblem)
    case choosing([FactoryProject])
    /// Nobody can say what became of a command from before. The owner asks again or gives up on it.
    case unsettled(FactoryCommand, CommandState.Unresolved)
    /// Notes that this login can't ask about: files that can't be understood, and commands of an earlier login. The
    /// owner has to know of them. They stay.
    case unclear(unreadable: Int, ofOthers: Int)
    /// The desk lives as long as this sign-in.
    case open(FactoryDesk)
  }
  public enum SignInProblem: Hashable, Sendable {
    case address
    case login
    case source(SourceProblem)
  }
  /// How a command ended that no screen asks about any more.
  public struct End: Sendable {
    public let command: FactoryCommand
    public let answer: CommandAnswer
  }

  /// Identifies the sign-in that showed a recovery button, even when the next one has the same notes.
  public private(set) var signInID = UUID()
  public private(set) var state = State.opening
  /// Shown one by one, from the first. Each stays noted until the owner has seen it.
  public private(set) var ends: [End] = []
  /// An end that the owner has read and that this device can't put away now. It stays, and OK can be pressed again.
  package private(set) var stuckEnd: FactoryCommand.ID?
  @ObservationIgnored private var leaving: Set<FactoryCommand.ID> = []
  /// The end to show now. It waits for the screens, which then show the way to an approval.
  package var shownEnd: End? { if case .open = state { ends.first } else { nil } }
  /// The owner wants to send what an earlier login has sent, too, and nobody can say how that ended.
  public private(set) var stuck: FactoryCommand?
  /// False when this device can't keep the login, so that it is asked for again at the next start.
  public private(set) var keepsLogin = true
  public var address: String { settings.string(forKey: Self.addressKey) ?? "" }

  @ObservationIgnored private let logins: any LoginStore
  @ObservationIgnored private let settings: UserDefaults
  @ObservationIgnored private let folder: URL
  @ObservationIgnored private let every: Duration
  /// A login that the device's own store didn't take, as in a Mac app without a signing team.
  @ObservationIgnored private var held: (login: String, address: URL)?
  @ObservationIgnored private var connection: (transport: Transport, login: LiveLogin)?
  @ObservationIgnored private var source: HTTPSource?
  @ObservationIgnored private var desk: FactoryDesk?
  /// The owner knows of the unclear notes.
  @ObservationIgnored private var passedUnclear = false
  @ObservationIgnored private var isStepping = false
  /// A sign-out is under way. The loop begins nothing with a login that goes.
  @ObservationIgnored private var isLeaving = false
  /// Each step ends the ones before it, so that a late answer changes nothing.
  @ObservationIgnored private var turn = 0
  private static let (addressKey, projectKey) = ("factoryAddress", "factoryProject")

  /// `service` names the app in the Keychain.
  public convenience init(service: String) {
    self.init(logins: KeychainLogins(service: service), settings: .standard, folder: SavedCommands.folder)
  }
  init(logins: any LoginStore, settings: UserDefaults, folder: URL, askEvery every: Duration = .seconds(5)) {
    self.logins = logins
    self.settings = settings
    self.folder = folder
    self.every = every
  }

  /// Opens what this device is signed in to, tries again while that can't be asked, and follows what was accepted. Each
  /// window starts it with `.task`; together they ask no more than one. A window that closes interrupts no question.
  public func run() async {
    while !Task.isCancelled {
      if !isStepping, !isLeaving {
        isStepping = true
        // A sign-out can begin before the task does.
        await Task { if !isLeaving { await step() } }.value
        isStepping = false
      }
      try? await Task.sleep(for: every)
    }
  }
  private func step() async {
    switch state {
    case .opening, .waiting: await open()
    case .unsettled: await settle()
    case .open: await follow()
    case .entering, .signedOut, .choosing, .unclear: break
    }
  }

  /// Takes a login that was made for this device in the terminal. It is kept only when the factory knows it.
  public func signIn(address text: String, login: String) async {
    leave(.entering)
    let mine = turn
    let login = login.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let address = Self.address(text), let new = connect(address, login) else {
      return state = .signedOut(.address)
    }
    guard Transport.canBeLogin(login) else { return state = .signedOut(.login) }
    do throws(SourceProblem) {
      let found = try await HTTPSource.discover(new.transport)
      guard turn == mine else { return }
      let isKept = await Self.keep(login, for: address, logins)
      guard turn == mine else { return }
      (keepsLogin, held) = (isKept, isKept ? nil : (login, address))
      settings.set(address.absoluteString, forKey: Self.addressKey)
      settings.removeObject(forKey: Self.projectKey)
      passedUnclear = false
      await enter(found, new)
    } catch {
      if turn == mine { state = .signedOut(.source(error)) }
    }
  }
  public func choose(_ project: FactoryProject) async {
    guard case .choosing = state, let connection else { return }
    state = .entering
    settings.set(project.id, forKey: Self.projectKey)
    await enter([project], connection)
  }

  /// Asks for the receipt of the command from before once more.
  public func ask() async {
    if case .unsettled = state { await settle() }
  }
  /// The owner looks at the present state and decides anew. This doesn't say that nothing was done. False when this
  /// device can't forget the command now.
  public func giveUp(_ id: FactoryCommand.ID?, signIn: UUID) async -> Bool {
    guard signIn == signInID else { return true }
    switch state {
    case .unsettled(let command, _) where command.id == id:
      guard let source, await source.forget(command) else { return false }
      guard source === self.source else { return true }
    case .unclear where id == nil: passedUnclear = true
    default: return true
    }
    await settle()
    return true
  }
  /// The owner has seen how exactly this command ended. It stays in `ends` until its note is gone: as long as it is there,
  /// nothing takes the note for a new result.
  public func seen(_ id: FactoryCommand.ID) async {
    guard let source, let end = ends.first(where: { $0.command.id == id }), leaving.insert(id).inserted else { return }
    defer { leaving.remove(id) }
    let isGone = await source.forget(end.command)
    guard source === self.source else { return }
    stuckEnd = isGone ? nil : id
    guard isGone else { return }
    ends.removeAll { $0.command.id == id }
    desk?.seen(end.command, end.answer)
  }

  /// The owner has checked what `stuck` did, or leaves it at that. Only with `sendAgain` its note goes, so that the
  /// same thing can be sent anew; this sends nothing. It says why nothing has changed when the factory or this device
  /// can't tell now whether that is right, and the question stays.
  public func answerStuck(_ id: FactoryCommand.ID, signIn: UUID, sendAgain: Bool) async -> SourceProblem? {
    guard signIn == signInID, let command = stuck, command.id == id, let source else { return nil }
    if sendAgain { do throws(SourceProblem) { try await source.release(command) } catch { return error } }
    if source === self.source, stuck == command { stuck = nil }
    return nil
  }

  /// Removes the login and then its notes from this device. The login itself is ended in the terminal. False when not
  /// everything could be removed; the session goes on then, and it can be tried again.
  public func signOut() async -> Bool {
    guard !isLeaving else { return false }
    isLeaving = true
    defer { isLeaving = false }
    let mine = signInID
    if let address = Self.address(address) {
      let login = connection?.login.text ?? (held?.address == address ? held?.login : nil)
      do { try await Self.remove(login, at: address, logins, folder, source?.saved) } catch { return false }
      // Somebody signs in anew meanwhile, and that is another login.
      guard signInID == mine else { return true }
    }
    settings.removeObject(forKey: Self.addressKey)
    settings.removeObject(forKey: Self.projectKey)
    held = nil
    leave(.signedOut(nil))
    return true
  }
  /// The Keychain and the files can keep it waiting, so the screens don't.
  @concurrent private static func remove(
    _ known: String?, at address: URL, _ logins: any LoginStore, _ folder: URL, _ saved: SavedCommands?
  ) async throws {
    let login = try known ?? logins.token(for: address)
    try logins.forget(address)
    guard let login else { return }
    func clean() throws { try SavedCommands.removeAll(of: login, at: address, in: folder) }
    if let saved { try saved.close(clean) } else { try clean() }
  }
  /// The only way out of a login and out of a connection. Nothing that was learned with it stays on a screen; what is
  /// still noted is found again by the next one.
  private func leave(_ next: State) {
    turn += 1
    signInID = UUID()
    source?.saved?.close {}
    connection?.login.end()
    (connection, source, desk, ends, stuck, stuckEnd) = (nil, nil, nil, [], nil, nil)
    state = next
  }

  @concurrent private static func keep(_ login: String, for address: URL, _ logins: any LoginStore) async -> Bool {
    (try? logins.keep(login, for: address)) != nil
  }
  @concurrent private static func kept(for address: URL, _ logins: any LoginStore) async throws -> String? {
    try logins.token(for: address)
  }

  private func open() async {
    leave(state)
    let mine = turn
    guard let address = Self.address(address) else { return state = .signedOut(nil) }
    let login: String?
    do { login = try await held?.address == address ? held?.login : Self.kept(for: address, logins) } catch {
      if turn == mine { state = .waiting(.loginUnavailable) }
      return
    }
    guard turn == mine else { return }
    guard let login, let new = connect(address, login) else { return state = .signedOut(nil) }
    do throws(SourceProblem) {
      let found = try await HTTPSource.discover(new.transport)
      if turn == mine { await enter(found, new) }
    } catch {
      if turn == mine { state = error == .signedOut ? .signedOut(.source(error)) : .waiting(error) }
    }
  }

  private func enter(_ found: [FactoryProject], _ new: (transport: Transport, login: LiveLogin)) async {
    connection = new
    let last = settings.string(forKey: Self.projectKey)
    guard let project = found.first(where: { $0.id == last }) ?? (found.count == 1 ? found[0] : nil) else {
      return state = found.isEmpty ? .waiting(.gone) : .choosing(found)
    }
    let source = HTTPSource(
      new.transport, project, login: new.login.text, commandsIn: folder, askEvery: every
    ) { [weak self, login = new.login] command in
      Task { @MainActor in if let self, self.connection?.login === login { self.stuck = command } }
    }
    (self.source, desk) = (source, FactoryDesk(source))
    await settle()
  }
  /// The screens come only when each command from before has an end, is known to be under way, or was given up.
  private func settle() async {
    guard let source, let desk else { return }
    turn += 1
    let mine = turn
    do throws(SourceProblem) {
      let notes = try await source.noted()
      var others = 0
      var underWay: [FactoryCommand] = []
      for note in notes.others {
        let answer = try await source.claim(note.command, input: note.input)
        guard turn == mine else { return }
        guard let answer else {
          others += 1
          continue
        }
        if answer == .accepted { underWay.append(note.command) } else { ends.append(End(command: note.command, answer: answer)) }
      }
      for command in notes.own where !ends.contains(where: { $0.command.id == command.id }) {
        var why = CommandState.Unresolved.notKnown
        var answer: CommandAnswer?
        do throws(SourceProblem) { answer = try await source.outcome(of: command) } catch { why = .notAsked(error) }
        guard turn == mine else { return }
        guard let answer else { return state = .unsettled(command, why) }
        if answer == .accepted { underWay.append(command) } else { ends.append(End(command: command, answer: answer)) }
      }
      guard turn == mine else { return }
      let isClear = notes.unreadable + others == 0 || passedUnclear
      // An approval that is under way is in no list of the factory. On the desk it has a page until it has an end.
      if isClear { for command in underWay { desk.takeUp(command) } }
      state = isClear ? .open(desk) : .unclear(unreadable: notes.unreadable, ofOthers: others)
    } catch {
      if turn == mine { state = .waiting(error) }
    }
  }
  /// What is noted when the desk doesn't know of it. It is shown whatever the factory says about it, also nothing.
  private func follow() async {
    guard let source, let desk else { return }
    func isShown(_ command: FactoryCommand) -> Bool {
      desk.holds(command.id) || ends.contains { $0.command.id == command.id }
    }
    for command in (try? await source.unattended()) ?? [] where !isShown(command) {
      var (answer, why) = (CommandAnswer?.none, CommandState.Unresolved.notKnown)
      do throws(SourceProblem) { answer = try await source.outcome(of: command) } catch { why = .notAsked(error) }
      // Its note can have gone since, because the owner has just put it away.
      let isNoted = (try? await source.unsettled())?.contains { $0.id == command.id } == true
      guard source === self.source else { return }
      if !isNoted || isShown(command) { continue }
      switch answer {
      case nil: desk.takeUp(command, why)
      case .accepted: desk.takeUp(command)
      case let end?: ends.append(End(command: command, answer: end))
      }
    }
  }

  /// A login that has ended shows the form again. What was sent before stays noted: the next login can ask for it.
  private func connect(_ address: URL, _ login: String) -> (transport: Transport, login: LiveLogin)? {
    let login = LiveLogin(login, address)
    return Transport(address: address, logins: login) { [weak self] in
      Task { @MainActor in
        guard let self, self.connection?.login === login else { return }
        self.leave(.signedOut(.source(.signedOut)))
      }
    }.map { ($0, login) }
  }
  /// One way to write an address, for a login belongs to exactly one.
  static func address(_ text: String) -> URL? {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard var parts = URLComponents(string: text), let scheme = parts.scheme, let host = parts.host else { return nil }
    (parts.scheme, parts.host) = (scheme.lowercased(), host.lowercased())
    while parts.path.hasSuffix("/") { parts.path.removeLast() }
    return parts.url
  }
}

extension FactorySession.SignInProblem {
  public var text: String {
    switch self {
    case .address: "This is no address of a factory. It begins with https://, or with http://127.0.0.1 on this device."
    case .login: "This is no login. Copy the whole line that the terminal printed."
    // Without a login nothing is tried again by itself.
    case .source(.offline): "The factory can't be reached from here. Look at the address, then sign in again."
    case .source(.noAnswer): "The factory gave no usable answer. Look at the address, then sign in again."
    case .source(let problem): problem.text
    }
  }
}

/// The login of one connection. After its end nothing is sent with it any more, and the next login is not used by what
/// was begun before.
private final class LiveLogin: LoginStore {
  let text: String
  private let factory: URL
  private let isOver = Mutex(false)
  init(_ text: String, _ factory: URL) { (self.text, self.factory) = (text, factory) }
  func end() { isOver.withLock { $0 = true } }
  func token(for asked: URL) -> String? { asked == factory && !isOver.withLock { $0 } ? text : nil }
  func keep(_: String, for _: URL) {}
  func forget(_: URL) {}
}
