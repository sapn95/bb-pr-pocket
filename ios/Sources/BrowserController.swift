import SwiftUI
import UIKit
import WebKit

/// Opens the server's dashboard and injects the shared UI into it. Everything else is in ui/.
final class BrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let accounts = AccountStore()
    private var web: WKWebView?
    private var hasTidiedUp = false

    /// Kept, because WebKit forgets a session without an end date together with its store.
    private var stores: [UUID: WKWebsiteDataStore] = [:]

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard web == nil, presentedViewController == nil else { return }
        if let account = accounts.current { open(account) } else { showAccounts() }
    }

    private func store(of account: Account) -> WKWebsiteDataStore {
        if let known = stores[account.id] { return known }
        let store = account.id == Account.first ? .default() : WKWebsiteDataStore(forIdentifier: account.id)
        stores[account.id] = store
        return store
    }

    /// The way out when a sign-in page leads nowhere: shake the phone.
    override func motionEnded(_ motion: UIEvent.EventSubtype, with event: UIEvent?) {
        if motion == .motionShake { showAccounts() }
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

    /// Opens the account in a new web view, so that no page of another one stays within reach.
    private func open(_ account: Account) {
        guard let server = Server(account.server),
              let file = Bundle.main.url(forResource: "pocket", withExtension: "js"),
              let source = try? String(contentsOf: file, encoding: .utf8),
              let quoted = try? String(decoding: JSONEncoder().encode(server.origin), as: UTF8.self)
        else { fatalError("pocket.js is missing from the app") }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = store(of: account)
        // WebKit runs this on every page. The script itself checks the origin first.
        configuration.userContentController.addUserScript(
            WKUserScript(
                source: source.replacingOccurrences(of: "\"__POCKET_ORIGIN__\"", with: quoted),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        closePage()
        let web = WKWebView(frame: view.bounds, configuration: configuration)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        view.addSubview(web)
        self.web = web
        web.load(URLRequest(url: server.dashboard))
    }

    private func closePage() {
        web?.navigationDelegate = nil
        web?.stopLoading()
        web?.removeFromSuperview()
        web = nil
    }

    private func showAccounts() {
        guard presentedViewController == nil else { return }
        let list = AccountsView(
            accounts: accounts,
            open: { [weak self] account in
                guard let self else { return }
                accounts.choose(account)
                // Only then, because a failure is not shown while the sheet is still there.
                dismiss(animated: true) { self.open(account) }
            },
            forget: { [weak self] account in await self?.forget(account) }
        )
        present(UIHostingController(rootView: list), animated: true)
    }

    /// Ends the session of this account on the phone, including that of a sign-in service.
    private func forget(_ account: Account) async {
        if account.id == accounts.current?.id { closePage() }
        await store(of: account).removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
            modifiedSince: .distantPast
        )
        stores[account.id] = nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        let isMain = action.targetFrame?.isMainFrame ?? true
        let scheme = action.request.url?.scheme
        if isMain, scheme == "pocket", let url = action.request.url {
            if url.host == "accounts" { showAccounts() }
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

    /// Tidying up waits for the first page, so that nothing competes with it at the start.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation?) {
        guard !hasTidiedUp else { return }
        hasTidiedUp = true
        accounts.removeLeftovers()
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
        alert.addAction(UIAlertAction(title: "Accounts", style: .default) { [weak self] _ in self?.showAccounts() })
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
            if let self, let account = accounts.current { open(account) }
        })
        present(alert, animated: true)
    }
}
