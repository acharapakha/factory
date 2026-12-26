import FactoryModel
import FactoryTheme
import SwiftUI

/// Draws every visible dependency route in one SwiftUI Canvas and emphasizes edges of the selected ticket.
public struct BoardCanvas: View {
  @Environment(\.factoryTheme) private var theme
  public let scene: BoardScene
  public let selected: TicketKey?

  public init(scene: BoardScene, selected: TicketKey?) {
    self.scene = scene
    self.selected = selected
  }

  public var body: some View {
    Canvas { context, _ in
      var (quiet, trouble, emphasized, emphasizedTrouble, arrows) = (Path(), Path(), Path(), Path(), Path())
      for route in scene.routes where !route.points.isEmpty {
        let isSelected = selected.map { route.edge.from == $0 || route.edge.to == $0 } ?? false
        if isSelected {
          if route.edge.isTrouble { emphasizedTrouble.addLines(route.points) } else { emphasized.addLines(route.points) }
          if let last = route.points.last {
            let dx: CGFloat = route.pointsLeftAtEnd ? 6 : -6
            arrows.addLines([last, CGPoint(x: last.x + dx, y: last.y - 3.5), CGPoint(x: last.x + dx, y: last.y + 3.5)])
            arrows.closeSubpath()
          }
        } else if route.edge.isTrouble {
          trouble.addLines(route.points)
        } else {
          quiet.addLines(route.points)
        }
      }
      let hasSel = selected != nil
      let base = StrokeStyle(lineWidth: hasSel ? 1.0 : 1.25, lineCap: .round, lineJoin: .round)
      let strong = StrokeStyle(lineWidth: 2.25, lineCap: .round, lineJoin: .round)
      context.stroke(quiet, with: .color(hasSel ? theme.border.opacity(0.45) : theme.borderEmphasized), style: base)
      context.stroke(trouble, with: .color(hasSel ? theme.mark(.attention).opacity(0.45) : theme.mark(.attention)), style: base)
      if hasSel {
        context.stroke(emphasized, with: .color(theme.accent), style: strong)
        context.stroke(emphasizedTrouble, with: .color(theme.mark(.attention)), style: strong)
        context.fill(arrows, with: .color(theme.accent))
      }
    }
    .frame(width: scene.contentSize.width, height: scene.contentSize.height)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
