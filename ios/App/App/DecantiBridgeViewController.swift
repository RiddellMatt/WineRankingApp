import UIKit
import Capacitor
import AuthenticationServices

/// Keeps WKWebView underlay on-brand during rubber-banding (TestFlight overscroll feedback).
final class DecantiBridgeViewController: CAPBridgeViewController {
    private var didApplyScrollChrome = false

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // App-local plugins are registered here; they are not npm packages.
        bridge?.registerPluginInstance(DecantiAppleSignInPlugin())
        bridge?.registerPluginInstance(DecantiAppearancePlugin())
        applyScrollChromeIfNeeded()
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
        // Rubber-band with matched underlay (classic --bg #12080c). Disabling bounce makes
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
        }
        #endif

        let underlay = UIColor(red: 18 / 255, green: 8 / 255, blue: 12 / 255, alpha: 1)
        webView.isOpaque = true
        webView.backgroundColor = underlay
        scroll.backgroundColor = underlay
        view.backgroundColor = underlay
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

    /// The last style the web layer asked for, kept so it can be applied again
    /// once the view is in a window.
    private static var currentStyle: UIUserInterfaceStyle = .unspecified

    /// `style`: "light", "dark", or anything else to follow the system again.
    @objc func setStyle(_ call: CAPPluginCall) {
        let style: UIUserInterfaceStyle
        switch call.getString("style") ?? "" {
        case "light": style = .light
        case "dark": style = .dark
        default: style = .unspecified
        }
        DispatchQueue.main.async {
            DecantiAppearancePlugin.currentStyle = style
            DecantiAppearancePlugin.applyCurrentStyle()
            call.resolve()
        }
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
            request.requestedScopes = [.fullName, .email]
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
