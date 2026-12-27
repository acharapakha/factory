import Foundation

public enum Clock {
  /// A moment in the owner's own time zone and form. The day is left out for today.
  public static func short(_ date: Date) -> String {
    Calendar.current.isDateInToday(date)
      ? date.formatted(date: .omitted, time: .shortened) : date.formatted(date: .abbreviated, time: .shortened)
  }
  /// How long something took or is ago, in the terminal's words.
  public static func span(minutes: Int) -> String {
    let hours = minutes / 60
    if minutes < 1 { return "less than a minute" }
    if hours < 1 { return "\(minutes) min" }
    return hours < 48 ? "\(hours) h \(minutes % 60) min" : "\(hours / 24) days"
  }
  /// How long ago it was. The clocks of two machines can differ, so a moment that is still to come counts as now.
  public static func age(of date: Date, at now: Date) -> String {
    "\(span(minutes: Int((now.timeIntervalSince(date) / 60).rounded(.down)))) ago"
  }
}
