/// A name that the factory gives out. Each kind has a type of its own, so that no two are mixed up.
public protocol Name: RawRepresentable, Hashable, Sendable, Codable, CustomStringConvertible, ExpressibleByStringInterpolation
where RawValue == String {
  init(rawValue: String)
}
extension Name {
  public init(_ rawValue: String) { self.init(rawValue: rawValue) }
  public init(stringLiteral value: String) { self.init(rawValue: value) }
  public var description: String { rawValue }
}

public struct ItemID: Name {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
}
public struct ApprovalID: Name {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
}
/// The key of a ticket in the tracker, as people say it.
public struct TicketKey: Name {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
}
/// `sha256:` and 64 digits. What a decision is about: another digest is another request.
public struct Digest: Name {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
}

/// The one shape of all IDs in the factory's contracts. No sign in it means anything to a shell.
func isID(_ text: String) -> Bool { text.wholeMatch(of: /[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}/) != nil }

/// A word of the factory that a newer server may have more of than this app knows.
public enum Open<Known: RawRepresentable & Hashable & Sendable>: Hashable, Sendable where Known.RawValue == String {
  case known(Known)
  case other(String)

  public init(_ word: String) {
    self = Known(rawValue: word).map(Self.known) ?? .other(word)
  }
  public var word: String {
    switch self {
    case .known(let known): known.rawValue
    case .other(let word): word
    }
  }
}
extension Open: Codable {
  public init(from decoder: any Decoder) throws {
    self.init(try decoder.singleValueContainer().decode(String.self))
  }
  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()
    try container.encode(word)
  }
}
