import UIKit
import WebKit

/// Opens the server's dashboard and injects the shared UI into it. Everything else is in ui/.
final class BrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private static let key = "server"
    private let web = WKWebView()

    override func loadView() { view = web }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = .systemBackground
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard web.url == nil, presentedViewController == nil else { return }
        if let server = saved { open(server) } else { askForServer() }
    }

    /// The way out when a sign-in page leads nowhere: shake the phone.
    override func motionEnded(_ motion: UIEvent.EventSubtype, with event: UIEvent?) {
        if motion == .motionShake { askForServer() }
    }

    /// Sign-in pages may ask for a new window. There is only this one.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        webView.load(action.request)
        return nil
    }

    private var saved: Server? { UserDefaults.standard.string(forKey: Self.key).flatMap(Server.init) }

    private func open(_ server: Server) {
        guard let file = Bundle.main.url(forResource: "pocket", withExtension: "js"),
              let source = try? String(contentsOf: file, encoding: .utf8),
              let quoted = try? String(decoding: JSONEncoder().encode(server.origin), as: UTF8.self)
        else { fatalError("pocket.js is missing from the app") }
        let content = web.configuration.userContentController
        content.removeAllUserScripts()
        // WebKit runs this on every page. The script itself checks the origin first.
        content.addUserScript(
            WKUserScript(
                source: source.replacingOccurrences(of: "\"__POCKET_ORIGIN__\"", with: quoted),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        web.load(URLRequest(url: server.dashboard))
    }

    private func askForServer(_ message: String? = nil) {
        guard presentedViewController == nil else { return }
        let current = saved
        let alert = UIAlertController(title: "Bitbucket server", message: message, preferredStyle: .alert)
        alert.addTextField {
            $0.placeholder = "https://bitbucket.example.com"
            $0.text = current?.base
            $0.keyboardType = .URL
            $0.autocapitalizationType = .none
            $0.autocorrectionType = .no
        }
        if current != nil { alert.addAction(UIAlertAction(title: "Cancel", style: .cancel)) }
        alert.addAction(UIAlertAction(title: "Open", style: .default) { [weak self, weak alert] _ in
            guard let self else { return }
            guard let server = Server(alert?.textFields?.first?.text ?? "") else {
                return self.askForServer("Enter an https address.")
            }
            Task {
                if server != current { await self.forgetSession() }
                UserDefaults.standard.set(server.base, forKey: Self.key)
                self.open(server)
            }
        })
        present(alert, animated: true)
    }

    private func forgetSession() async {
        await web.configuration.websiteDataStore.removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
            modifiedSince: .distantPast
        )
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        let isMain = action.targetFrame?.isMainFrame ?? true
        let scheme = action.request.url?.scheme
        if isMain, scheme == "pocket", let url = action.request.url {
            if url.host == "server" { askForServer() }
            if url.host == "open", action.navigationType == .linkActivated { openOutside(url) }
        }
        // Sign-in pages use about:blank and the like inside frames.
        return !isMain || scheme == "https" ? .allow : .cancel
    }

    private func openOutside(_ link: URL) {
        let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems
        guard let address = items?.first(where: { $0.name == "url" })?.value,
              let url = URL(string: address), ["https", "http"].contains(url.scheme)
        else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation?, withError error: any Error) {
        let error = error as NSError
        // Replaced by another navigation, or refused above.
        if error.code == NSURLErrorCancelled || error.domain == "WebKitErrorDomain" { return }
        guard presentedViewController == nil else { return }
        let alert = UIAlertController(
            title: "The page did not load",
            message: error.localizedDescription,
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "Change server", style: .default) { [weak self] _ in self?.askForServer() })
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
            if let self, let server = self.saved { self.open(server) }
        })
        present(alert, animated: true)
    }
}
