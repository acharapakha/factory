import FactoryModel
import Foundation

/// The commands to one project whose end is not known, in a file for each. They survive the end of the app, but no
/// sign-out. They can't be read while the device is locked, and no backup takes them along.
struct SavedCommands: Sendable {
  private struct Saved: Codable {
    let command: FactoryCommand
    let at: Date
  }
  static let folder = URL.applicationSupportDirectory.appending(path: "Commands", directoryHint: .isDirectory)
  private let root: URL
  private let own: URL

  init(in root: URL, factory: URL, project: String) {
    self.root = root
    own = root.appending(
      path: String(HTTPSource.digest(Data("\(factory.absoluteString) \(project)".utf8)).dropFirst(7)),
      directoryHint: .isDirectory)
  }

  /// The oldest first. It throws when the files can't be read now, because then a command may wait unseen.
  func all() throws -> [FactoryCommand] {
    guard FileManager.default.fileExists(atPath: own.path()) else { return [] }
    let files = try FileManager.default.contentsOfDirectory(at: own, includingPropertiesForKeys: nil)
    return try files.filter { $0.pathExtension == "json" }.compactMap { file -> Saved? in
      let data = try Data(contentsOf: file)
      // Another version of the app may have written another form. It can't be asked for, so it holds up nothing.
      guard let saved = try? JSONDecoder().decode(Saved.self, from: data) else {
        try FileManager.default.removeItem(at: file)
        return nil
      }
      return saved
    }
    .sorted { $0.at < $1.at }.map(\.command)
  }

  /// A one-time code is left out. It is of no use later, and nothing is sent again.
  func keep(_ command: FactoryCommand) throws {
    let attributes: [FileAttributeKey: Any] = [.posixPermissions: 0o700, .protectionKey: FileProtectionType.complete]
    try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true, attributes: attributes)
    var (values, root) = (URLResourceValues(), root)
    values.isExcludedFromBackup = true
    try root.setResourceValues(values)
    var action = command.action
    if case .approve(let id, let digest, _) = action { action = .approve(id, digest: digest, code: nil) }
    let data = try JSONEncoder().encode(Saved(command: FactoryCommand(action, id: command.id), at: .now))
    try data.write(to: file(command), options: [.atomic, .completeFileProtection])
    // The command leaves only when its note would survive a power cut.
    let handle = try FileHandle(forUpdating: file(command))
    defer { try? handle.close() }
    try handle.synchronize()
  }
  func remove(_ command: FactoryCommand) throws {
    do { try FileManager.default.removeItem(at: file(command)) } catch CocoaError.fileNoSuchFile {}
  }
  /// Everything of every factory and project.
  static func removeAll(in root: URL) throws {
    do { try FileManager.default.removeItem(at: root) } catch CocoaError.fileNoSuchFile {}
  }
  private func file(_ command: FactoryCommand) -> URL { own.appending(path: "\(command.id.wire).json") }
}
