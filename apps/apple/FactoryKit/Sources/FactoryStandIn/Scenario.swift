// No release has a made-up factory in it.
#if DEBUG
import Foundation

/// The made-up situations that a screen has to look right in. Start an app in one with `-scenario <name>`.
public enum Scenario: String, CaseIterable, Identifiable, Sendable {
  case everyday
  /// A project in which nothing has happened yet.
  case empty
  /// Work goes on or has ended, and nobody is needed.
  case nobodyNeeded
  /// All work has ended, so the next ticket can be started. In the others an open item holds that up.
  case nothingOpen
  /// 300 items and 500 tickets.
  case many
  /// Each answer takes four seconds.
  case slow
  /// The factory can't be reached at all.
  case offline
  /// It answers, and is gone ten seconds later. What is shown becomes old.
  case goesOffline
  case signedOut
  /// The items can be read, but not the inbox. Nothing may say that nobody is needed.
  case inboxUnknown
  /// Eight seconds after it is opened, the critical request is approved at another place.
  case decidedElsewhere
  /// Eight seconds after it is opened, the critical request asks for something else.
  case changedWhileOpen
  /// The command arrives, but its first answer is lost. The factory knows it ten seconds later.
  case answerLost
  /// A command never leaves this device.
  case commandNotSent
  /// The factory keeps a command, and does it five seconds later.
  case accepted
  /// Two devices decide at once. The factory keeps the command of this one, and five seconds later the other has won.
  case otherDeviceWins
  case refused
  /// While a start is being confirmed somebody writes something else in the ticket, so it is asked for again.
  case ticketChanges
  /// An approval needs a one-time code. `123456` is right.
  case code
  /// 20,000 lines in 41 files.
  case hugeChange
  /// The change of the critical request can't be read, and that of the other one is not the right one.
  case changeUnreadable

  public var id: String { rawValue }

  /// What `-scenario <name>` says, `everyday` for a name that there is not, and nil without it: then the app shows the
  /// real factory.
  public static var fromLaunch: Scenario? {
    UserDefaults.standard.string(forKey: "scenario").map { Scenario(rawValue: $0) ?? .everyday }
  }
}
#endif
