// What a problem means for the owner. The terminal's sentences for these speak of its own options, so the apps have
// their own, once for both.

extension SourceProblem {
  public var text: String {
    switch self {
    case .offline: "The factory can't be reached from here. This app keeps trying."
    case .signedOut: "This device is not signed in, or its login is no longer valid."
    case .noAnswer: "The factory gave no usable answer. This app keeps trying."
    case .gone: "This is no longer there, or not for this login."
    case .loginUnavailable: "The login on this device can't be read now. Unlock the device."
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
    case .earlierUnsettled: "An earlier request about this is not settled yet. Nothing more was sent."
    case .notSaved: "This device couldn't note the request, so nothing was sent. Unlock it, then try again."
    case .notSent(let problem): "Nothing was sent. \(problem.text)"
    case .other(let code): "The factory refused it. Nothing was done. (\(code))"
    }
  }
}

extension CommandState.Unresolved {
  /// None of them says that nothing was done.
  public var text: String {
    switch self {
    case .notKnown:
      "The factory has no record of it, so it probably never arrived. Look at the present state before you decide anew."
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
