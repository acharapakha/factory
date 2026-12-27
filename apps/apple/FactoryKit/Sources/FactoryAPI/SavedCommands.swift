import FactoryModel
import Foundation
import Synchronization

/// The commands to one project whose end the owner has not seen, in a file for each. They survive the end of the app, and
/// a sign-out takes only those of the login that leaves. They can't be read while the device is locked, and no backup takes them along.
final class SavedCommands: Sendable {
  /// Only this connection can write through this store. Sign-out and a late answer cannot pass each other.
  private let closed = Mutex(false)
  func close(_ clean: () throws -> Void) rethrows {
    try closed.withLock {
      try clean()
      $0 = true
    }
  }
  private func change(_ write: () throws -> Void) throws {
    try closed.withLock {
      guard !$0 else { throw SourceProblem.signedOut }
      try write()
    }
  }

  /// What has to be known to ask for a receipt and to say what it is about. No authenticator code or private words.
  private struct Note: Codable {
    let id: UUID
    let operation: String
    let subject: String
    let digest: String?
    let input: String
    let login: String
    let at: Date
    var refusal: String?

    init(_ command: FactoryCommand, input: String, login: String) {
      (id, operation, at) = (command.id, command.action.kind.rawValue, .now)
      (self.input, self.login) = (input, login)
      switch command.action {
      case .approve(let approval, let digest, _), .reject(let approval, let digest, _), .withdraw(let approval, let digest):
        (subject, self.digest) = (approval.rawValue, digest.rawValue)
      case .start(let ticket, _, _): (subject, digest) = (ticket.rawValue, nil)
      case .resume(let item, _), .cancel(let item, _, _): (subject, digest) = (item.rawValue, nil)
      }
    }
    var command: FactoryCommand? {
      let action: FactoryCommand.Action
      switch (FactoryCommand.Kind(rawValue: operation), digest.map { Digest($0) }) {
      case (.approve, let digest?): action = .approve(ApprovalID(subject), digest: digest, code: nil)
      case (.reject, let digest?): action = .reject(ApprovalID(subject), digest: digest, reason: "")
      case (.withdraw, let digest?): action = .withdraw(ApprovalID(subject), digest: digest)
      case (.start, nil): action = .start(TicketKey(subject), seen: nil, revision: nil)
      case (.resume, nil): action = .resume(ItemID(subject), seen: nil)
      case (.cancel, nil): action = .cancel(ItemID(subject), seen: nil, reason: nil)
      default: return nil
      }
      return FactoryCommand(action, id: id)
    }
  }
  struct Other: Sendable {
    let command: FactoryCommand
    let input: String
    let at: Date
  }
  /// The oldest first.
  struct Found: Sendable {
    /// Sent with the present login.
    var own: [FactoryCommand] = []
    /// Sent with another one, so perhaps by somebody else. `input` is the digest of all that was sent.
    var others: [Other] = []
    /// Files that say nothing to this app. They stay, for each may stand for a command that was carried out.
    var unreadable = 0
  }
  static let folder = URL.applicationSupportDirectory.appending(path: "Commands", directoryHint: .isDirectory)
  private let root: URL
  private let own: URL
  private let login: String

  private init(root: URL, own: URL, login: String) { (self.root, self.own, self.login) = (root, own, login) }
  /// A login is a long random text, so its digest tells nothing about it.
  init(in root: URL, factory: URL, project: String, login: String) {
    self.root = root
    own = root.appending(
      path: Self.mark("\(factory.absoluteString) \(project)"), directoryHint: .isDirectory)
    self.login = Self.mark("\(factory.absoluteString) \(login)")
  }
  private static func mark(_ text: String) -> String { String(HTTPSource.digest(Data(text.utf8)).dropFirst(7)) }

  /// It throws when the files can't be read now, because then a command may wait unseen.
  func all() throws -> Found {
    guard try root.exists(), try own.exists() else { return Found() }
    var found = Found()
    let files = try FileManager.default.contentsOfDirectory(at: own, includingPropertiesForKeys: nil)
    var notes: [Note] = []
    for file in files where file.pathExtension == "json" {
      let data = try Data(contentsOf: file)
      if let note = try? JSONDecoder().decode(Note.self, from: data), note.command != nil, self.file(note.id) == file.lastPathComponent {
        notes.append(note)
      } else {
        found.unreadable += 1
      }
    }
    for note in notes.sorted(by: { $0.at < $1.at }) {
      guard let command = note.command else { continue }
      if note.login == login { found.own.append(command) } else { found.others.append(Other(command: command, input: note.input, at: note.at)) }
    }
    return found
  }

  func details(of command: FactoryCommand) throws(SourceProblem) -> (input: String, refusal: String?) {
    let note: Note
    do {
      let data = try Data(contentsOf: own.appending(path: file(command.id)))
      note = try JSONDecoder().decode(Note.self, from: data)
    } catch { throw .loginUnavailable }
    guard note.login == login, note.id == command.id, let action = note.command?.action,
      action.kind == command.action.kind, action.subject == command.action.subject, action.digest == command.action.digest
    else { throw .noAnswer }
    return (note.input, note.refusal)
  }

  func keep(_ command: FactoryCommand, input: String, refusal: String? = nil) throws {
    var note = Note(command, input: input, login: login)
    if let refusal {
      let isKnown = refusal == Transport.scanTimeout || Wire.ProblemCodeValue(rawValue: refusal) != nil
      note.refusal = isKnown ? refusal : "unknown"
    }
    try change { try write(note) }
  }
  private func write(_ note: Note) throws {
    let attributes: [FileAttributeKey: Any] = [.posixPermissions: 0o700, .protectionKey: FileProtectionType.complete]
    try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true, attributes: attributes)
    var (values, root) = (URLResourceValues(), root)
    values.isExcludedFromBackup = true
    try root.setResourceValues(values)
    let file = own.appending(path: file(note.id))
    try JSONEncoder().encode(note).write(to: file, options: [.atomic, .completeFileProtection])
    // The command leaves only when its note would survive a power cut.
    let handle = try FileHandle(forUpdating: file)
    defer { try? handle.close() }
    try handle.synchronize()
  }
  func remove(_ command: FactoryCommand) throws { try change { try Self.remove(own.appending(path: file(command.id))) } }
  /// What this login has sent, to every project.
  static func removeAll(of login: String, at factory: URL, in root: URL) throws {
    guard try root.exists() else { return }
    for folder in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
      let saved = SavedCommands(root: root, own: folder, login: mark("\(factory.absoluteString) \(login)"))
      for command in try saved.all().own { try saved.remove(command) }
    }
  }

  private static func remove(_ url: URL) throws {
    do { try FileManager.default.removeItem(at: url) } catch CocoaError.fileNoSuchFile {}
  }
  private func file(_ id: UUID) -> String { "\(id.wire).json" }
}

extension URL {
  /// Unlike `fileExists`, it doesn't take a folder that can't be looked at for one that isn't there.
  fileprivate func exists() throws -> Bool {
    do { return try checkResourceIsReachable() } catch CocoaError.fileReadNoSuchFile { return false }
  }
}
