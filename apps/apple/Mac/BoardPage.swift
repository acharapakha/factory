import FactoryBoard
import FactoryModel
import SwiftUI

/// All work of the project and the tickets that wait for it.
struct BoardPage: View {
  let desk: Desk
  @State var model = BoardModel()

  var body: some View {
    TimelineView(.periodic(from: .now, by: 5)) { time in
      MacBoardView(model: model, board: desk.board.state, queue: desk.queue.state, now: time.date)
    }
    .onChange(of: model.selection) {
      guard let card = model.selectedCard else { return }
      switch card.kind {
      case .work(let id, _, _): desk.open(.item(id))
      case .approval(let request): desk.open(.approval(request.id))
      case .trackerInProgress, .queue: desk.open(.ticket(card.id))
      }
    }
    .task { await desk.queue.run() }
  }
}
