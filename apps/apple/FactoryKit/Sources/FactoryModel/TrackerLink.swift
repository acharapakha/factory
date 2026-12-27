import Foundation

/// What the apps know about the trackers whose tickets they link to.
public enum Tracker {
  private static let known = ["linear": (name: "Linear", host: "linear.app")]

  public static func name(of source: String?) -> String {
    guard let source, !source.isEmpty else { return "the tracker" }
    return known[source]?.name ?? source
  }
  /// The address of a ticket, or nil when it doesn't lead to the tracker it is said to come from. Every link to a ticket
  /// goes through here: the address is text from outside.
  public static func link(_ url: URL?, source: String?) -> URL? {
    guard let url, let source, let expected = known[source],
      let parts = URLComponents(url: url, resolvingAgainstBaseURL: true),
      parts.scheme?.lowercased() == "https", parts.host?.lowercased() == expected.host,
      parts.port == nil || parts.port == 443, parts.user == nil, parts.password == nil
    else { return nil }
    return url
  }
}
