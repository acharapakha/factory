import FactoryBoard
import FactoryModel
import FactoryTheme
import Observation
import SwiftUI

/// Where the owner is on the board. It lives as long as the desk, so whoever comes back finds the same card in the same
/// place.
@Observable
final class BoardPlace {
  let model = BoardModel()
  var picture: BoardPicture?
  /// How far the picture is scrolled down.
  @ObservationIgnored var top: CGFloat = 0
}

/// All work of the project and the tickets that wait for it. The arrow keys choose a card, Return or a click opens it.
struct BoardPage: View {
  let desk: Desk

  var body: some View {
    TimelineView(.periodic(from: .now, by: 5)) { time in
      BoardView(desk: desk, now: time.date)
    }
    .task { await desk.queue.run() }
  }
}

private struct BoardView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var textSize
  @Environment(\.accessibilityVoiceOverEnabled) private var hasVoiceOver
  let desk: Desk
  let now: Date
  @State private var width: CGFloat = 0
  @FocusState private var isFocused: Bool

  private var place: BoardPlace { desk.boardPlace }
  private var model: BoardModel { place.model }
  private var isList: Bool {
    MacBoardView.shouldUseList(voiceOverEnabled: hasVoiceOver, dynamicTypeSize: textSize, availableWidth: width)
  }
  /// Between the margins and beside a scroll bar that is always there. It goes in steps, so that a window that is being
  /// resized is not laid out anew for each point. The list has a picture, too, for the arrow keys follow its lines.
  private var pictureWidth: CGFloat {
    let least = BoardGeometry.minimumPictureWidth - 3 * FactorySpacing.lg
    return max(least, ((width - 3 * FactorySpacing.lg) / 8).rounded(.down) * 8)
  }
  /// Why no ticket that is ready can be started. It is the same for all of them.
  private var hold: String? {
    guard let first = model.projection.columns[BoardColumn.ready.rawValue].first,
      let hold = desk.core.startHold(of: first.id), case .openWork = hold
    else { return nil }
    return "No ready ticket can be started now. \(hold.text)"
  }

  var body: some View {
    let (board, queue, scale) = (desk.board.state, desk.queue.state, textSize.factoryScaleFactor)
    VStack(spacing: 0) {
      if let hold {
        Words(hold, .detail).padding(.horizontal, FactorySpacing.lg).padding(.vertical, FactorySpacing.sm)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(theme.surface)
      }
      if !isList, model.projection.phase == .content, !model.projection.isEmpty, let picture = place.picture {
        PictureView(desk: desk, picture: picture)
      } else {
        BoardListView(
          projection: model.projection,
          selection: Binding {
            model.selection
          } set: {
            if let key = $0 { desk.openCard(key) }
          })
      }
    }
    .frame(minWidth: 0, maxWidth: .infinity)
    .background(theme.background)
    .focusable()
    .focused($isFocused)
    // The chosen card shows where the keys go. Without one the whole board does.
    .focusEffectDisabled(model.selection != nil)
    .onAppear { isFocused = true }
    .onKeyPress(.downArrow) { walk(.down) }
    .onKeyPress(.upArrow) { walk(.up) }
    .onKeyPress(.leftArrow) { walk(.back) }
    .onKeyPress(.rightArrow) { walk(.ahead) }
    .onKeyPress(.return) {
      guard let key = model.selection else { return .ignored }
      desk.openCard(key)
      return .handled
    }
    .onKeyPress(.escape) {
      model.choose(nil)
      return .handled
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .onChange(of: BoardProjection.accessRefusal(board: board, queue: queue), initial: true) { _, refusal in
      guard refusal != nil else { return }
      model.clearOnAccessRefusal(board: board, queue: queue)
      place.picture = nil
    }
    .task(id: BoardModel.key(board: board, queue: queue, now: now, pictureWidth: pictureWidth, scale: scale)) {
      await model.update(board: board, queue: queue, now: now, pictureWidth: pictureWidth, scale: scale)
      let (projection, pictureWidth) = (model.projection, pictureWidth)
      guard !Task.isCancelled else { return }
      let picture = await Task.detached(priority: .userInitiated) {
        BoardPicture(projection, width: pictureWidth, scale: scale)
      }.value
      if !Task.isCancelled { place.picture = picture }
    }
  }

  /// Left and right follow a line, and where there is none they go to the next column.
  private func walk(_ direction: BoardWalkDirection) -> KeyPress.Result {
    if model.walk(direction) != nil { return .handled }
    guard !isList, let next = place.picture?.beside(model.selection, direction) else { return .ignored }
    model.choose(next)
    return .handled
  }
}
