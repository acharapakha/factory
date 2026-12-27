#if os(iOS)
  import FactoryTheme
  import SwiftUI
  import UIKit

  /// Lies over everything of a scene, sheets and confirmations too, from the moment it is no longer active. The system
  /// keeps a picture of the last look of an app, and other people see it when the apps are switched.
  struct PrivacyCover: UIViewRepresentable {
    let theme: FactoryTheme
    func makeUIView(context _: Context) -> Anchor { Anchor() }
    func updateUIView(_ anchor: Anchor, context _: Context) { anchor.color = UIColor(theme.background) }

    /// Knows the scene that the screens are in.
    final class Anchor: UIView {
      var color = UIColor.black
      private var cover: UIWindow?

      override func didMoveToWindow() {
        super.didMoveToWindow()
        NotificationCenter.default.removeObserver(self)
        uncover()
        guard let scene = window?.windowScene else { return }
        let add = NotificationCenter.default.addObserver(_:selector:name:object:)
        add(self, #selector(coverAll), UIScene.willDeactivateNotification, scene)
        add(self, #selector(uncover), UIScene.didActivateNotification, scene)
      }
      @objc private func coverAll() {
        guard cover == nil, let scene = window?.windowScene else { return }
        let cover = UIWindow(windowScene: scene)
        cover.windowLevel = .alert + 1
        cover.rootViewController = UIViewController()
        cover.rootViewController?.view.backgroundColor = color
        cover.isHidden = false
        self.cover = cover
      }
      @objc private func uncover() {
        cover?.isHidden = true
        cover = nil
      }
    }
  }
#endif
