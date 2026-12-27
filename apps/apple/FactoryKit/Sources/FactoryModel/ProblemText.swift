// What a problem means for the owner. The terminal's sentences for these speak of its own options, so the apps have
// their own, once for both.

extension SourceProblem {
  public var text: String {
    switch self {
    case .offline, .noAnswer: "\(textOnce) This app keeps trying."
    default: textOnce
    }
  }
  /// For what is asked or sent once and not tried again by itself: a command, and the question of a confirmation.
  public var textOnce: String {
    switch self {
    case .offline: "The factory can't be reached from here."
    case .signedOut: "This device is not signed in, or its login is no longer valid."
    case .noAnswer: "The factory gave no usable answer."
    case .gone: "This is no longer there, or not for this login."
    case .loginUnavailable: "What this app keeps on this device can't be read now. Unlock the device."
    case .versionsDiffer: "This app and the factory have no common version. Update the older one."
    }
  }
}

extension Refusal {
  /// None of them did anything.
  public var text: String {
    switch self {
    case .changed: "The request changed in the meantime. Nothing was decided. Read the present one first."
    case .notAsShown: "This has changed since it was shown. Nothing was done. Look at it as it is now, then decide anew."
    case .decidedElsewhere: "The request is already closed. Nothing more was done."
    case .wrongCode: "The code was refused. Nothing was approved. Wait for the next code, then try again."
    case .notAllowed: "This login may not do that. Nothing was done."
    case .notOffered: "This can't be done from here yet. Nothing was done."
    case .confirmationOver: "The time to confirm is over. Nothing was approved. Start the approval again."
    case .earlierUnsettled: "An earlier request like this from this device is not settled yet. Nothing more was sent. The terminal can still do it."
    case .notSaved: "This device couldn't note the request, so nothing was sent. Unlock it, then try again."
    case .notSent(let problem): "Nothing was sent. \(problem.textOnce)"
    case .other("no_stopped_run"): "Nothing of this item is stopped, so there is nothing to let go on."
    case .other("several_stopped_runs"):
      "More than one run of this item is stopped, and this app can't say which one to let go on. The terminal can."
    case .other(let code): "The factory refused it. Nothing was done. \(reasonText(code))"
    }
  }
}

extension ApprovalEnd {
  public var text: String {
    switch self {
    case .approved: "It is approved."
    case .used: "It was approved, and the factory has acted on it."
    case .denied: "It was rejected or sent back."
    case .expired: "Nobody answered it in time."
    case .withdrawn: "Its approval was taken back."
    case .voided: "It no longer counts: the change, a rule or its item is not what it was about."
    case .unknown: "It is closed. This app can't tell how."
    }
  }
}

extension TicketQueue.Failure {
  public var text: String { Words.trackerFailures[reason] ?? unknownReason }
}

extension StartHold {
  public var text: String {
    switch self {
    case .notCurrent: "What this app knows is not current, so nothing can be started from it."
    case .trackerSilent(let failure):
      "The tracker gave no current answer, so this may no longer be so.\(failure.map { " \($0.text)" } ?? "")"
    case .notListed: "The tracker no longer lists this ticket."
    case .started: "Somebody is at work on this ticket already."
    case .waitsFor(let keys):
      keys.isEmpty ? "This ticket is not ready." : "This ticket waits for \(keys.map(\.rawValue).joined(separator: ", "))."
    case .openWork(let items):
      if items.count == 1, let item = items.first {
        "\(item.ticket) \(item.standing) The next ticket can be started when it has ended."
      } else {
        "\(items.first.map { "\($0.ticket)" } ?? "A ticket") and \(items.count - 1) more are not closed yet. The next ticket can be started when they have ended."
      }
    }
  }
}
extension WorkItem {
  /// The board's words for the item that holds up the others.
  fileprivate var standing: String {
    if record.facts.state == .known(.stopping) { return "is being cancelled." }
    return switch status.attention {
    case .needsYou: "needs you first."
    case .working, .waiting: "is at work."
    case .stuck: "is stuck."
    case .unknown, .delivered, .failed, .cancelled: "is not closed yet."
    }
  }
}

extension CommandAnswer {
  public var text: String {
    switch self {
    case .accepted: "The factory has it, and it is not done yet."
    case .done: "It is done."
    case .refused(let refusal): refusal.text
    }
  }
}

extension CommandState.Unresolved {
  /// None of them says that nothing was done.
  public var text: String {
    switch self {
    case .notKnown:
      "The factory gives no receipt for it. Nobody knows whether it was done. Look at the present state before you decide anew."
    case .notAsked(let problem): "Nobody knows yet whether it was done. \(problem.text)"
    }
  }
}

extension CommandState.Unresolved {
  /// The same for a command that the factory has accepted.
  public var textAfterAcceptance: String {
    switch self {
    case .notKnown: "The factory accepted it, but gives no receipt for it now. Nobody knows whether it was done. Look at the present state."
    case .notAsked(let problem): "The factory accepted it. Whether it is done by now could not be asked. \(problem.text)"
    }
  }
}

extension TicketAnswer {
  /// Why a start could not be asked for.
  static func text(refused reason: String) -> String {
    "The text of this ticket can't be read now. \(Words.trackerFailures[reason] ?? reasonText(reason)) Nothing was started."
  }
}

extension ScreenState {
  /// What has to stand beside an old answer that is still shown. What it says about now may no longer be so.
  public var staleNote: String? {
    guard case .stale(_, let readAt, let problem) = self else { return nil }
    return "Last known at \(Clock.short(readAt)). It may be different now.\(problem.map { " \($0.text)" } ?? "")"
  }
}

extension FactoryCommand.Action {
  public var text: String {
    switch self {
    case .approve(let id, _, _): "Approve request \(id)"
    case .reject(let id, _, _): "Reject request \(id)"
    case .withdraw(let id, _): "Take back the approval of request \(id)"
    case .start(let ticket, _, _): "Start ticket \(ticket)"
    case .resume(let id, _): "Let item \(id) go on"
    case .cancel(let id, _, _): "End item \(id)"
    }
  }
}

extension ApprovalCard.Evidence {
  /// What it is, in words. It is a record and not a result: nothing here says that a check has passed.
  public var label: String {
    let kind = name.split(separator: ":").first.map(String.init) ?? name
    return switch kind {
    case "diff": "The change"
    case "critical_mark": "Record of the critical check"
    case "check_result": "Record of a check"
    default: kind.prefix(1).uppercased() + kind.dropFirst().replacing("_", with: " ")
    }
  }
}

extension ApprovalCard.Step {
  /// The words for a code of an action or of a condition. An unknown one stays as it is.
  public static func words(_ code: String) -> String {
    switch code {
    case "git_push", "vcs.push": "pushing the commit"
    case "open_pr": "opening the pull request"
    case "update_pr": "changing the pull request"
    case "merge", "vcs.pull_request.merge": "merging the pull request"
    case "base_precondition": "the target branch hasn't moved"
    case "ci_green": "all required checks have passed"
    default: written(code)
    }
  }
}
