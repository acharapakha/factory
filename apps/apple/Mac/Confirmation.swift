import FactoryModel
import FactoryTheme
import SwiftUI

/// The words around one command: on its button, on its confirmation and what can't be undone.
struct Asking {
  let button: String
  let key: KeyEquivalent
  let title: String
  let consequence: String
  let confirm: String
  var tone: FactoryTone?

  init(_ kind: FactoryCommand.Kind, canTakeBack: Bool) {
    switch kind {
    case .approve:
      (button, key, confirm) = ("Approve…", "a", "Approve this change")
      title = "Approve exactly this change?"
      consequence =
        canTakeBack
        ? "It can be taken back only as long as nothing was done under it." : "It can't be taken back from here."
    case .reject:
      (button, key, confirm, tone) = ("Reject…", "j", "Reject this change", .danger)
      title = "Reject this change?"
      consequence = "This ends the work on the item, and nothing is merged. It can't be taken back."
    case .withdraw:
      (button, key, confirm) = ("Take it back…", "b", "Take the approval back")
      title = "Take the approval back?"
      consequence =
        "This works only as long as nothing was done under it. The factory asks again then, and only you can approve that one."
    case .start:
      (button, key, confirm) = ("Start…", "s", "Start this ticket")
      title = "Start this ticket?"
      consequence =
        "The factory makes an item of it, and agents begin to work. You can end the item later, but not get back what they have used."
    case .resume:
      (button, key, confirm) = ("Let it go on…", "g", "Let it go on")
      title = "Let the stopped work go on?"
      consequence =
        "If the agent hadn't finished this step, it starts the step again and its work so far is lost. That can't be taken back."
    case .cancel:
      (button, key, confirm, tone) = ("End it…", "e", "End this item", .danger)
      title = "End this item?"
      consequence =
        "The factory stops the work on it for good. It can't be taken back. What was merged already stays merged."
    }
  }
  /// To stop asking about something that was sent.
  init(givingUp action: FactoryCommand.Action?) {
    (button, key, confirm, tone) = ("Stop asking…", "k", "Stop asking", .danger)
    title = "Stop asking about this?"
    consequence =
      "\(action.map { "\($0.text). " } ?? "")This doesn't cancel it: the factory may have done it or still do it. This device forgets it, and if you send it again, it can be done twice."
  }
}
