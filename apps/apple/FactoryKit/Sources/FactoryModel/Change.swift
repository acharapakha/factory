import FactoryDiff
import Foundation

/// The exact change of a request, or why there is none to show.
public enum ChangeAnswer: Hashable, Sendable {
  case shown(Change)
  /// The request has no single change of files.
  case none
  /// The stored change could not be read.
  case unreadable
  /// What the factory sent is not what the request is bound to. Nothing of it is shown.
  case differs
}

/// The viewer and the approval use the same reading of the stored bytes.
public struct Change: Hashable, Sendable {
  public let commit: String
  public let digest: Digest
  public let fileCount: Int
  fileprivate let parsed: DiffChange
  public var bytes: Data { parsed.bytes }
  public var byteCount: Int { bytes.count }
  public var isComplete: Bool { parsed.isComplete }

  public init(commit: String, digest: Digest, bytes: Data) {
    self.commit = commit
    self.digest = digest
    parsed = DiffChange(bytes)
    fileCount = parsed.fileCount
  }
}

extension DiffView {
  public init(change: Change) { self.init(parsed: change.parsed) }
}
