import SwiftUI
import UIKit
import WebKit

/// Opens the server's dashboard and injects the shared UI into it. Everything else is in ui/.
final class BrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let accounts = AccountStore()
    private var web: WKWebView?
    /// Windows that a sign-in page opened, the newest on top.
    private var popups: [WKWebView] = []
    private var server: Server?
    private var hasTidiedUp = false
    private var crashes = Crashes()
    /// What went wrong, until it can be shown.
    private var failure: Failure?
    /// The app's own page has a button for the accounts. Any other page needs one from here.
    private var needsWayOut = false { didSet { updateBar() } }
    private let pages = UIView()
    private let bar = UIStackView()
    private var closeButton = UIButton()

    private struct Failure {
        let title: String
        let message: String
        /// The page behind the alert is still of use.
        var canStay = false
    }

    /// Kept, because WebKit forgets a session without an end date together with its store.
    private var stores: [UUID: WKWebsiteDataStore] = [:]

    override var canBecomeFirstResponder: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        closeButton = barButton("Close", image: "xmark") { [weak self] in
            if let self, let popup = popups.last { close(popup) }
        }
        let accountsButton = barButton("Accounts", image: "person.crop.circle") { [weak self] in self?.showAccounts() }
        bar.isLayoutMarginsRelativeArrangement = true
        bar.directionalLayoutMargins = .init(top: 0, leading: 8, bottom: 0, trailing: 8)
        for part in [closeButton, UIView(), accountsButton] { bar.addArrangedSubview(part) }
        // A bar of its own, so that it never covers a field of a sign-in page.
        let stack = UIStackView(arrangedSubviews: [bar, pages])
        stack.axis = .vertical
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.topAnchor),
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        ])
        updateBar()
    }

    private func barButton(_ title: String, image: String, action: @escaping () -> Void) -> UIButton {
        var style = UIButton.Configuration.plain()
        style.imagePadding = 6
        let button = UIButton(
            configuration: style,
            primaryAction: UIAction(title: title, image: UIImage(systemName: image)) { _ in action() }
        )
        button.accessibilityLabel = title
        // Below required, because a hidden bar has no height.
        let height = button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        height.priority = .required - 1
        height.isActive = true
        return button
    }

    private func updateBar() {
        closeButton.isHidden = popups.isEmpty
        bar.isHidden = !needsWayOut && popups.isEmpty
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Without a first responder a shake reaches nobody.
        becomeFirstResponder()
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

    /// Sign-in pages may open a window and wait for its answer. WebKit's configuration keeps the two
    /// connected, with the same data store.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        let popup = page(with: configuration)
        // VoiceOver stays off the pages below.
        popup.accessibilityViewIsModal = true
        popups.append(popup)
        updateBar()
        UIAccessibility.post(notification: .screenChanged, argument: popup)
        return popup
    }

    func webViewDidClose(_ webView: WKWebView) {
        close(webView)
    }

    private func close(_ popup: WKWebView) {
        guard let index = popups.firstIndex(of: popup) else { return }
        popups.remove(at: index)
        discard(popup)
        updateBar()
        UIAccessibility.post(notification: .screenChanged, argument: popups.last ?? web)
    }

    private func page(with configuration: WKWebViewConfiguration) -> WKWebView {
        let page = WKWebView(frame: pages.bounds, configuration: configuration)
        page.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
        page.backgroundColor = .systemBackground
        pages.addSubview(page)
        return page
    }

    private func discard(_ page: WKWebView) {
        page.navigationDelegate = nil
        page.stopLoading()
        page.removeFromSuperview()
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
        self.server = server
        let web = page(with: configuration)
        // No white flash in dark mode. Popups stay opaque, or the page below shows through.
        web.isOpaque = false
        self.web = web
        updateBar()
        web.load(URLRequest(url: server.dashboard))
        // A server that does not answer must not leave a blank screen without a way out.
        Task { [weak self, weak web] in
            try? await Task.sleep(for: .seconds(3))
            if let self, let web, web === self.web, web.backForwardList.currentItem == nil { needsWayOut = true }
        }
    }

    private func closePage() {
        for page in popups + [web].compactMap({ $0 }) { discard(page) }
        popups = []
        web = nil
        failure = nil
        needsWayOut = false
    }

    private func showAccounts() {
        guard presentedViewController == nil else { return }
        let list = AccountsView(
            accounts: accounts,
            open: { [weak self] account in
                guard let self else { return }
                accounts.choose(account)
                failure = nil
                // Only then, because a failure is not shown while the sheet is still there.
                dismiss(animated: true) { self.open(account) }
            },
            forget: { [weak self] account in await self?.forget(account) }
        )
        present(Sheet(rootView: list) { [weak self] in
            self?.becomeFirstResponder()
            self?.showFailure()
        }, animated: true)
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
        let url = action.request.url
        let isMain = action.targetFrame?.isMainFrame ?? true
        if isMain, url?.scheme == "pocket", let url {
            // Sign-in pages and other sites have no say over the accounts or the browser.
            let source = action.sourceFrame.securityOrigin
            if server?.owns(scheme: source.protocol, host: source.host, port: source.port) == true {
                if url.host == "accounts" { showAccounts() }
                if url.host == "open", action.navigationType == .linkActivated { openOutside(url) }
            }
            return .cancel
        }
        if mayLoad(url, inFrame: !isMain, inPopup: action.targetFrame == nil || webView !== web) { return .allow }
        fail(Failure(
            title: "The page did not load",
            message: "The app only opens https pages, and this one leads to \(shortAddress(url)).",
            canStay: web?.backForwardList.currentItem != nil
        ))
        return .cancel
    }

    private func openOutside(_ link: URL) {
        let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems
        guard let address = items?.first(where: { $0.name == "url" })?.value,
              let url = URL(string: address), ["https", "http"].contains(url.scheme)
        else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation?) {
        guard webView === web else { return }
        needsWayOut = server?.isOwnPage(webView.url) != true
        // A page without a background of its own expects a white one, not the dark view behind it.
        webView.isOpaque = needsWayOut
    }

    /// Tidying up waits for the first page, so that nothing competes with it at the start.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation?) {
        guard !hasTidiedUp else { return }
        hasTidiedUp = true
        accounts.removeLeftovers()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation?, withError error: any Error) {
        let error = error as NSError
        // Replaced by another navigation, or refused above (WebKit's "frame load interrupted").
        if error.code == NSURLErrorCancelled || (error.domain == "WebKitErrorDomain" && error.code == 102) { return }
        fail(Failure(
            title: "The page did not load",
            message: error.localizedDescription,
            canStay: web?.backForwardList.currentItem != nil
        ))
    }

    /// iOS ends the process of a page when memory runs low, and leaves the page blank.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView !== web { return close(webView) }
        if crashes.mayReopen(), let account = accounts.current { return open(account) }
        needsWayOut = true
        fail(Failure(title: "The page stopped working", message: "It closed again right after it was reopened."))
    }

    private func fail(_ new: Failure) {
        failure = new
        if web?.backForwardList.currentItem == nil { needsWayOut = true }
        showFailure()
    }

    /// Waits while something else is on the screen, such as the accounts.
    private func showFailure() {
        guard let failure, view.window != nil, presentedViewController == nil else { return }
        self.failure = nil
        let alert = UIAlertController(title: failure.title, message: failure.message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Accounts", style: .default) { [weak self] _ in
            // Comes back if the accounts are closed again without opening one.
            if !failure.canStay { self?.failure = failure }
            self?.showAccounts()
        })
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
            if let self, let account = accounts.current { open(account) }
        })
        if failure.canStay { alert.addAction(UIAlertAction(title: "OK", style: .cancel)) }
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        _ = await ask(message, from: frame, buttons: ["OK"])
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo
    ) async -> Bool {
        await ask(message, from: frame, buttons: ["Cancel", "OK"]) != nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo
    ) async -> String? {
        await ask(prompt, from: frame, field: defaultText ?? "", buttons: ["Cancel", "OK"])
    }

    /// A dialog of a page. Returns the typed text, or "" without a field, and nil for "Cancel".
    private func ask(_ message: String, from frame: WKFrameInfo, field: String? = nil, buttons: [String]) async -> String? {
        // WebKit waits for an answer, so there has to be one even if nothing can be shown.
        guard view.window != nil, presentedViewController == nil else { return nil }
        return await withCheckedContinuation { answer in
            let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
            if let field { alert.addTextField { $0.text = field } }
            for title in buttons {
                let isCancel = title == "Cancel"
                alert.addAction(UIAlertAction(title: title, style: isCancel ? .cancel : .default) { [weak self, weak alert] _ in
                    answer.resume(returning: isCancel ? nil : alert?.textFields?.first?.text ?? "")
                    // The alert is still on the way out.
                    Task { self?.showFailure() }
                })
            }
            present(alert, animated: true)
        }
    }
}

/// Says when it is gone, however it was closed.
private final class Sheet<Content: View>: UIHostingController<Content> {
    private let closed: () -> Void

    init(rootView: Content, closed: @escaping () -> Void) {
        self.closed = closed
        super.init(rootView: rootView)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used") }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // One turn later the presenter knows that nothing is in front of it any more.
        if isBeingDismissed { Task { closed() } }
    }
}
