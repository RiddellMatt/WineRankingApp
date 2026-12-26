import UIKit
import AdServices
import Capacitor
import AuthenticationServices

/// Keeps WKWebView underlay on-brand during rubber-banding (TestFlight overscroll feedback).
final class DecantiBridgeViewController: CAPBridgeViewController {
    /// The launch screen's colour (white or burgundy). It follows the phone's light or
    /// dark mode, or the theme once the web layer has pinned one.
    static let launchBackground = UIColor(named: "LaunchBackground") ?? .systemBackground

    private var didApplyScrollChrome = false

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // App-local plugins are registered here; they are not npm packages.
        bridge?.registerPluginInstance(DecantiAppleSignInPlugin())
        bridge?.registerPluginInstance(DecantiAppearancePlugin())
        bridge?.registerPluginInstance(DecantiInstallSourcePlugin())
        DecantiAppearancePlugin.bridgeController = self
        applyScrollChromeIfNeeded()
        showLaunchScreenInFirstFrame()
    }

    /// The splash plugin puts its copy of the launch screen up one step after the web view
    /// appears, so the app's first frames had the background but no wordmark (#481). This copy
    /// is there from the first frame. The plugin queued its own while loading, before this ran,
    /// so by the time this one is removed the plugin's is up.
    private func showLaunchScreenInFirstFrame() {
        guard let cover = UIStoryboard(name: "LaunchScreen", bundle: nil)
            .instantiateInitialViewController()?.view else { return }
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(cover)
        DispatchQueue.main.async { cover.removeFromSuperview() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // The theme can be sent before this view is in a window; apply it now.
        DecantiAppearancePlugin.applyCurrentStyle()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // WebView is nil until after first layout; apply once (re-applying every layout caused top-edge flicker).
        applyScrollChromeIfNeeded()
    }

    private func applyScrollChromeIfNeeded() {
        guard !didApplyScrollChrome, let webView = webView else { return }
        didApplyScrollChrome = true

        let scroll = webView.scrollView
        // Rubber-band with matched underlay (the theme's --bg). Disabling bounce makes
        // WKWebView fight scroll offset at y=0 and shake when pulling down/up past the top.
        scroll.bounces = true
        scroll.alwaysBounceVertical = true
        scroll.alwaysBounceHorizontal = false
        scroll.isDirectionalLockEnabled = true
        scroll.showsHorizontalScrollIndicator = false
        // Double-tap zoom without a reliable pinch back out leaves the UI stuck; native apps stay at 1×.
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        scroll.zoomScale = 1
        scroll.pinchGestureRecognizer?.isEnabled = false
        if #available(iOS 11.0, *) {
            // Safe areas come from CSS; avoid UIKit inset animation fighting layout on cold start.
            scroll.contentInsetAdjustmentBehavior = .never
        }
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            // iOS 26 shades the top of a scroll view under the status bar. Over the
            // dark underlay it showed as a dark band at the top, even in the White theme.
            scroll.topEdgeEffect.isHidden = true
            // The tab bar plugin makes the bar a bottom edge element, so iOS shades the
            // scroll view behind it. With Reduce Transparency on, iOS draws that shade
            // as an opaque band in the underlay colour, and the bar turned dark over it,
            // even in the White theme (seen on an iPhone 14 Pro).
            scroll.bottomEdgeEffect.isHidden = true
        }
        #endif

        // The launch screen's colour until the web layer sends the theme (DecantiAppearancePlugin).
        webView.isOpaque = true
        applyUnderlay(DecantiBridgeViewController.launchBackground)
    }

    /// The colour behind the page: seen while rubber-banding, and by anything iOS
    /// draws over the web view's edges. It follows the theme, so White never shows
    /// a dark band.
    func applyUnderlay(_ color: UIColor) {
        guard let webView = webView else { return }
        webView.backgroundColor = color
        webView.scrollView.backgroundColor = color
        // The tab bar plugin puts the bar in the web view's superview.
        webView.superview?.backgroundColor = color
    }
}

/// Tells iOS whether the app is showing its light (White) or dark (Red) theme.
/// The native tab bar's glass, alerts and the keyboard follow the system's
/// light or dark mode, not the web theme, so without this the White theme on a
/// phone in dark mode got a dark tab bar.
@objc(DecantiAppearancePlugin)
public class DecantiAppearancePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DecantiAppearancePlugin"
    public let jsName = "DecantiAppearance"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setStyle", returnType: CAPPluginReturnPromise)
    ]

    /// The last style and background the web layer asked for, kept so they can be
    /// applied again once the view is in a window.
    private static var currentStyle: UIUserInterfaceStyle = .unspecified
    private static var currentBackground: UIColor?
    static weak var bridgeController: DecantiBridgeViewController?

    /// `style`: "light", "dark", or anything else to follow the system again.
    /// `background`: the theme's page colour as #rrggbb.
    @objc func setStyle(_ call: CAPPluginCall) {
        let style: UIUserInterfaceStyle
        switch call.getString("style") ?? "" {
        case "light": style = .light
        case "dark": style = .dark
        default: style = .unspecified
        }
        let background = DecantiAppearancePlugin.color(fromHex: call.getString("background") ?? "")
        DispatchQueue.main.async {
            DecantiAppearancePlugin.currentStyle = style
            if let background = background {
                DecantiAppearancePlugin.currentBackground = background
            }
            DecantiAppearancePlugin.applyCurrentStyle()
            call.resolve()
        }
    }

    private static func color(fromHex hex: String) -> UIColor? {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return nil }
        return UIColor(
            red: CGFloat((value >> 16) & 0xFF) / 255,
            green: CGFloat((value >> 8) & 0xFF) / 255,
            blue: CGFloat(value & 0xFF) / 255,
            alpha: 1
        )
    }

    /// Sets every window of the app. The window, not the view controller, is what
    /// reaches the native tab bar: Capacitor's controller view is the web view
    /// itself, and the tab bar plugin adds the bar beside it, in the web view's
    /// superview. Setting only `view.window` missed the bar when the theme arrived
    /// at launch, before the web view was in a window.
    static func applyCurrentStyle() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.overrideUserInterfaceStyle = currentStyle
            }
        }
        if let background = currentBackground {
            bridgeController?.applyUnderlay(background)
        }
    }
}

/// Native Sign in with Apple: Apple's own sheet (Face ID, no web page). The web
/// layer hands the identity token to Supabase with signInWithIdToken.
@objc(DecantiAppleSignInPlugin)
public class DecantiAppleSignInPlugin: CAPPlugin, CAPBridgedPlugin,
    ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "DecantiAppleSignInPlugin"
    public let jsName = "DecantiAppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]

    private var pendingCall: CAPPluginCall?
    private var activeController: ASAuthorizationController?

    /// `nonce` is the SHA-256 (hex) of the raw nonce the web layer keeps for Supabase.
    /// `forDeletion`: the person is deleting their account (#615). Apple is asked for no
    /// name or email, and the answer has the one-time code that lets the server revoke access.
    @objc func authorize(_ call: CAPPluginCall) {
        guard let hashedNonce = call.getString("nonce"), !hashedNonce.isEmpty else {
            call.reject("Missing nonce.", "INVALID")
            return
        }
        DispatchQueue.main.async {
            if let previous = self.pendingCall {
                previous.reject("Sign in with Apple was cancelled.", "CANCELED")
            }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = call.getBool("forDeletion", false) ? [] : [.fullName, .email]
            request.nonce = hashedNonce

            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.pendingCall = call
            self.activeController = controller
            controller.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard let call = takePendingCall() else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8) else {
            call.reject("Apple did not return a sign-in token.", "NO_TOKEN")
            return
        }
        if call.getBool("forDeletion", false) {
            guard let codeData = credential.authorizationCode,
                  let code = String(data: codeData, encoding: .utf8) else {
                call.reject("Apple did not return a code.", "NO_CODE")
                return
            }
            call.resolve(["authorizationCode": code])
            return
        }
        // Apple sends the name only the first time someone signs in to the app.
        call.resolve([
            "identityToken": token,
            "givenName": credential.fullName?.givenName ?? "",
            "familyName": credential.fullName?.familyName ?? ""
        ])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = takePendingCall() else { return }
        if let authError = error as? ASAuthorizationError, authError.code == .canceled {
            call.reject("Sign in with Apple was cancelled.", "CANCELED")
            return
        }
        call.reject(error.localizedDescription, "FAILED")
    }

    private func takePendingCall() -> CAPPluginCall? {
        let call = pendingCall
        pendingCall = nil
        activeController = nil
        return call
    }
}

/// Apple's token for "which App Store ad led to this install" (#538). It needs no
/// tracking permission and says nothing about the person. The web layer trades it
/// for the campaign (src/lib/installSource.ts).
@objc(DecantiInstallSourcePlugin)
public class DecantiInstallSourcePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DecantiInstallSourcePlugin"
    public let jsName = "DecantiInstallSource"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "attributionToken", returnType: CAPPluginReturnPromise)
    ]

    @objc func attributionToken(_ call: CAPPluginCall) {
        // Can take a moment, and every plugin's calls share one queue.
        DispatchQueue.global(qos: .utility).async {
            do {
                call.resolve(["token": try AAAttribution.attributionToken()])
            } catch {
                call.reject(error.localizedDescription, "UNAVAILABLE")
            }
        }
    }
}
