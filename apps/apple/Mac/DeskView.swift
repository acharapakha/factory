import FactoryModel
import FactoryTheme
import SwiftUI

/// The window: the queue at the side, and beside it the board or what was opened.
struct DeskView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var textSize
  @Bindable var desk: Desk
  @State private var columns = NavigationSplitViewVisibility.all
  @State private var isNarrow = false

  var body: some View {
    NavigationSplitView(columnVisibility: $columns) {
      QueueList(desk: desk)
        .navigationSplitViewColumnWidth(min: 260, ideal: textSize.isAccessibilitySize ? 380 : 310, max: 460)
    } detail: {
      page
        // Large words would else ask for a window that is higher than the screen.
        .frame(minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(theme.background)
        .toolbar {
          ToolbarItem(placement: .principal) {
            Picker("Page", selection: $desk.page) {
              Text("Needs you").tag(Desk.Page.needsYou)
              Text("Board").tag(Desk.Page.board)
            }
            .pickerStyle(.segmented)
          }
        }
    }
    .navigationTitle(desk.board.state.value?.project ?? "Factory")
    .onGeometryChange(for: Bool.self) {
      $0.size.width < 1_000
    } action: {
      isNarrow = $0
    }
    .onChange(of: desk.page, initial: true, arrange)
    .onChange(of: desk.place, arrange)
    .onChange(of: isNarrow && textSize.isAccessibilitySize, arrange)
    .task { await desk.core.run() }
    .focusedSceneValue(desk)
  }

  /// The board has the whole window, and so has an entry in large words, whose answer bar needs the room. The queue is
  /// one click away there.
  private func arrange() {
    let needsRoom = desk.place != nil && isNarrow && textSize.isAccessibilitySize
    columns = desk.page == .board || needsRoom ? .detailOnly : .all
  }

  @ViewBuilder private var page: some View {
    if desk.page == .board {
      BoardPage(desk: desk)
    } else {
      switch desk.place {
      case .approval(let id):
        if let approval = desk.core.approval(id) {
          DecisionPage(desk: desk, approval: approval).id(ObjectIdentifier(approval))
        }
      case .item(let id): ItemPage(desk: desk, id: id).id(id)
      case .ticket(let key): TicketPage(desk: desk, key: key).id(key)
      case nil:
        ContentUnavailableView {
          Text("Choose an entry").factoryFont(.h3).foregroundStyle(theme.textStrong)
        } description: {
          Text("What needs you stands at the side. The board shows all work.").factoryFont(.body)
            .foregroundStyle(theme.text)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
  }
}

/// A page with the bar for what can be sent from it. The bar keeps its place while the page scrolls.
struct AnsweredPage<Content: View>: View {
  let desk: Desk
  let place: Desk.Place
  @ViewBuilder let content: Content
  @Environment(\.factoryTheme) private var theme

  var body: some View {
    GeometryReader { window in
      VStack(spacing: 0) {
        content.frame(minHeight: window.size.height * 0.4)
        if let note = desk.core.note {
          Words(note, tone: .attention).padding(.horizontal, FactorySpacing.xl).padding(.vertical, FactorySpacing.sm)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.surface)
        }
        if let answer = desk.answer(place), let command = desk.core.command(place) {
          AnswerBar(desk: desk, place: place, answer: answer, command: command).layoutPriority(1)
            // Nothing of one confirmation counts for the next: neither what was typed nor what was read.
            .id(desk.core.confirmation?.id)
        } else {
          // There is always a way out, also when nothing can be sent and the queue is not in sight.
          Button("Close", action: desk.leave).buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
            .padding(.horizontal, FactorySpacing.xl).padding(.vertical, FactorySpacing.lg)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.surface)
        }
      }
    }
    .onChange(of: desk.core.confirmationStatus) { desk.core.checkConfirmation() }
  }
}
