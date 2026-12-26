import SwiftUI

/// Plain-language list representation of a project board.
/// Used on iPhone, and on Mac whenever columns would be too narrow (< 186 pt) or text size is large.
/// Draws no dependency lines; every relationship is stated in clear words.
public struct BoardListView: View {
    public let project: BoardProject
    public let snapshot: BoardSnapshot
    public let style: BoardStyle
    public let selectedID: String?
    public let foldLimit: Int
    public let softNonTroubleTint: Bool
    public let onSelect: (String) -> Void
    public let onRetrySource: ((String) -> Void)?

    @State private var unfoldedGroups: Set<BoardListGroup> = []

    public init(
        project: BoardProject,
        snapshot: BoardSnapshot,
        style: BoardStyle = BoardStyle(),
        selectedID: String? = nil,
        foldLimit: Int = 6,
        softNonTroubleTint: Bool = true,
        onSelect: @escaping (String) -> Void = { _ in },
        onRetrySource: ((String) -> Void)? = nil
    ) {
        self.project = project
        self.snapshot = snapshot
        self.style = style
        self.selectedID = selectedID
        self.foldLimit = foldLimit
        self.softNonTroubleTint = softNonTroubleTint
        self.onSelect = onSelect
        self.onRetrySource = onRetrySource
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            sourceNotice
            circleNotices

            if project.cards.isEmpty && project.finished.isEmpty {
                emptyPanel
            } else if project.cards.isEmpty {
                allDonePanel
                finishedSection
            } else {
                ForEach(BoardListGroup.allCases, id: \.self) { group in
                    let groupCards = project.cards(in: group)
                    if !groupCards.isEmpty {
                        groupSection(group, cards: groupCards)
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(project.name)
    }

    @ViewBuilder
    private var sourceNotice: some View {
        let sourceTitle = project.sourceName ?? "Ticket system"
        let clockText = project.readingAsOf.map { BoardFormatting.clock($0, now: Date()) }
        switch project.readingStatus {
        case .none, .live:
            EmptyView()
        case .cached:
            noticePanel(
                tone: .warning,
                symbol: "clock",
                title: clockText.map { "Tickets from \($0)." } ?? "Tickets from an earlier reading.",
                detail: "What is ready or blocked may have changed."
            )
        case .unreachable, .checking:
            let retryNote = project.retryFailedAt.map {
                " Tried again at \(BoardFormatting.clock($0, now: Date())): no answer."
            } ?? ""
            VStack(alignment: .leading, spacing: 8) {
                noticePanel(
                    tone: .warning,
                    symbol: "clock.badge.exclamationmark",
                    title: clockText.map { "\(sourceTitle) has not answered since \($0)." }
                        ?? "\(sourceTitle) can't be reached.",
                    detail: "Running work is live. Tickets that have not started may have changed.\(retryNote)"
                )
                if let onRetrySource {
                    Button(project.readingStatus == .checking ? "Asking \(sourceTitle)…" : "Ask \(sourceTitle) again") {
                        onRetrySource(project.id)
                    }
                    .buttonStyle(.bordered)
                    .disabled(project.readingStatus == .checking || snapshot.isOffline)
                    .accessibilityIdentifier("board.list.retry.\(project.id)")
                }
            }
        }
    }

    @ViewBuilder
    private var circleNotices: some View {
        ForEach(project.circles, id: \.self) { circle in
            let loopText = (circle + circle.prefix(1)).joined(separator: " → ")
            noticePanel(
                tone: .danger,
                symbol: "arrow.triangle.2.circlepath",
                title: "\(circle.count) tickets wait for each other",
                detail: "\(loopText). None can start until one of these links is removed."
            )
        }
    }

    private var emptyPanel: some View {
        let title = project.readingStatus == .none
            ? "No ticket system is connected"
            : "No tickets yet"
        let detail = project.readingStatus == .none
            ? "\(project.name) has no ticket queue connected yet."
            : "There are no open or finished tickets in \(project.name)."
        return noticePanel(tone: .neutral, symbol: "tray", title: title, detail: detail)
    }

    private var allDonePanel: some View {
        noticePanel(
            tone: .neutral,
            symbol: "checkmark.circle",
            title: "All done",
            detail: "Every ticket of \(project.name) is finished and nothing is queued."
        )
    }

    @ViewBuilder
    private var finishedSection: some View {
        if !project.finished.isEmpty {
            groupSection(.finished, cards: project.finished)
        }
    }

    private func groupSection(_ group: BoardListGroup, cards: [BoardCard]) -> some View {
        let isOpen = unfoldedGroups.contains(group)
        let limit = group == .finished ? 0 : (group == .needsALook ? cards.count : foldLimit)
        let shown: [BoardCard] = {
            if isOpen || cards.count <= limit { return cards }
            if limit == 0 { return [] }
            return cards.enumerated().compactMap { idx, card in
                if idx < limit || !card.links.circle.isEmpty || card.id == selectedID {
                    return card
                }
                return nil
            }
        }()

        let titleSuffix: String = {
            if group == .ready, project.readingStatus != .live, let asOf = project.readingAsOf {
                return " as of \(BoardFormatting.clock(asOf, now: Date()))"
            }
            return ""
        }()

        return VStack(alignment: .leading, spacing: 8) {
            Text("\(group.title)\(titleSuffix) · \(cards.count)")
                .font(style.fonts.smallStrong)
                .foregroundStyle(style.colors.textSecondary)
                .accessibilityAddTraits(.isHeader)

            if group == .ready {
                Text("Ordered by priority, then oldest first.")
                    .font(style.fonts.small)
                    .foregroundStyle(style.colors.textSecondary)
            }

            if group == .blocked && !shown.isEmpty {
                let step1 = shown.filter { !$0.isFurtherBack }
                let step2 = shown.filter(\.isFurtherBack)
                if !step1.isEmpty {
                    subheading("Next, once started or ready work is done")
                    cardRows(step1)
                }
                if !step2.isEmpty {
                    subheading("After other blocked tickets")
                    cardRows(step2)
                }
            } else if !shown.isEmpty {
                cardRows(shown)
            }

            if cards.count > limit {
                let buttonLabel: String = if isOpen {
                    "Show fewer"
                } else if limit == 0 {
                    cards.count == 1 ? "Show 1 finished ticket" : "Show \(cards.count) finished tickets"
                } else {
                    "Show all \(cards.count)"
                }
                Button(buttonLabel) {
                    if unfoldedGroups.remove(group) == nil {
                        unfoldedGroups.insert(group)
                    }
                }
                .buttonStyle(.bordered)
                .font(style.fonts.smallStrong)
                .accessibilityLabel("\(buttonLabel), \(group.title)")
                .accessibilityIdentifier("board.list.fold.\(project.id).\(group.rawValue)")
            }
        }
    }

    private func subheading(_ text: String) -> some View {
        Text(text)
            .font(style.fonts.smallStrong)
            .foregroundStyle(style.colors.text)
            .padding(.top, 2)
            .accessibilityAddTraits(.isHeader)
    }

    private func cardRows(_ cards: [BoardCard]) -> some View {
        LazyVStack(alignment: .leading, spacing: 8) {
            ForEach(cards) { card in
                BoardListCardRow(
                    card: card,
                    snapshot: snapshot,
                    style: style,
                    isSelected: card.id == selectedID,
                    softNonTroubleTint: softNonTroubleTint,
                    onSelect: { onSelect(card.id) }
                )
                .id(card.id)
            }
        }
    }

    private enum NoticeTone { case neutral, warning, danger }

    private func noticePanel(tone: NoticeTone, symbol: String, title: String, detail: String) -> some View {
        let fill: Color = switch tone {
        case .neutral: style.colors.surface
        case .warning: style.colors.warningFill
        case .danger: style.colors.dangerFill
        }
        let iconColor: Color = switch tone {
        case .neutral: style.colors.textSecondary
        case .warning: style.colors.warningText
        case .danger: style.colors.dangerText
        }
        return HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: symbol)
                .foregroundStyle(iconColor)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(style.fonts.detailStrong)
                    .foregroundStyle(style.colors.heading)
                Text(detail)
                    .font(style.fonts.detail)
                    .foregroundStyle(style.colors.text)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(fill))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(style.colors.border, lineWidth: 1)
        )
        .accessibilityElement(children: .combine)
    }
}

/// One card row inside `BoardListView`.
private struct BoardListCardRow: View {
    let card: BoardCard
    let snapshot: BoardSnapshot
    let style: BoardStyle
    let isSelected: Bool
    let softNonTroubleTint: Bool
    let onSelect: () -> Void

    var body: some View {
        let cardColors = style.colors.card(card.state.tint)
        let relations = BoardEngine.sentenceRelations(for: card, in: snapshot)
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let fillColor: Color = {
            if !softNonTroubleTint || card.state.isTrouble {
                return cardColors.background.color
            }
            switch card.state {
            case .working, .ready, .wasReady:
                return cardColors.background.color.opacity(0.6)
            default:
                return style.colors.surface
            }
        }()

        Button(action: onSelect) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: card.state.symbolName)
                        .font(style.fonts.smallStrong)
                        .foregroundStyle(cardColors.word.color)
                        .accessibilityHidden(true)
                    Text(card.timeText.isEmpty ? card.state.word : "\(card.state.word) \(card.timeText)")
                        .font(style.fonts.smallStrong)
                        .foregroundStyle(cardColors.word.color)
                    Spacer(minLength: 4)
                    Text((card.isNew ? "New · " : "") + card.id)
                        .font(style.fonts.monoSmall)
                        .foregroundStyle(style.colors.textSecondary)
                }

                Text(card.title)
                    .font(style.fonts.bodyStrong)
                    .foregroundStyle(style.colors.heading)
                    .fixedSize(horizontal: false, vertical: true)

                if card.priority != .none {
                    Text("Priority: \(card.priority.label.lowercased())")
                        .font(style.fonts.small)
                        .foregroundStyle(style.colors.textSecondary)
                }

                if !card.reason.isEmpty {
                    Text(card.reason)
                        .font(style.fonts.detail)
                        .foregroundStyle(style.colors.text)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if let relations {
                    Text(relations)
                        .font(style.fonts.detail)
                        .foregroundStyle(card.links.needsLook ? style.colors.warningText : style.colors.text)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(shape.fill(fillColor))
            .overlay(
                shape.strokeBorder(
                    isSelected ? style.colors.accent : (card.state.isTrouble ? cardColors.edge.color : style.colors.border),
                    style: StrokeStyle(
                        lineWidth: isSelected ? 2 : 1,
                        dash: card.isOld && !isSelected ? [4, 3] : []
                    )
                )
            )
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(accessibilitySummary(relations: relations))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("card.\(card.id)")
    }

    private func accessibilitySummary(relations: String?) -> String {
        [
            "\(card.id), \(card.title)",
            card.timeText.isEmpty ? card.state.word : "\(card.state.word) \(card.timeText)",
            card.reason,
            relations ?? "",
            card.isNew ? "New" : "",
        ]
        .filter { !$0.isEmpty }
        .joined(separator: ". ")
    }
}
