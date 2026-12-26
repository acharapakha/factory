// What a problem means for the owner. The terminal's sentences for these speak of its own options, so the apps have
// their own, once for both.

extension SourceProblem {
  public var text: String {
    switch self {
    case .offline: "The factory can't be reached from here. This app keeps trying."
    case .signedOut: "This device is not signed in, or its login is no longer valid."
    case .noAnswer: "The factory gave no usable answer. This app keeps trying."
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
    case .decidedElsewhere: "The request is already closed. Nothing more was done."
    case .wrongCode: "The code was refused. Nothing was approved. Wait for the next code, then try again."
    case .notAllowed: "This login may not do that. Nothing was done."
    case .notOffered: "This can't be done from here yet. Nothing was done."
    case .confirmationOver: "The time to confirm is over. Nothing was approved. Start the approval again."
    case .earlierUnsettled: "An earlier request like this from this device is not settled yet. Nothing more was sent. The terminal can still do it."
    case .notSaved: "This device couldn't note the request, so nothing was sent. Unlock it, then try again."
    case .notSent(let problem): "Nothing was sent. \(problem.text)"
    case .other(let code): "The factory refused it. Nothing was done. (\(code))"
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
    case .start(let ticket): "Start ticket \(ticket)"
    case .resume(let id): "Let item \(id) go on"
    case .cancel(let id, _): "End item \(id)"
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
