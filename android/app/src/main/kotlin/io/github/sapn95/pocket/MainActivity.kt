package io.github.sapn95.pocket

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.RadioButton
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.webkit.ProfileStore
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Opens the server's dashboard and injects the shared UI into it. Everything else is in ui/. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var progress: ProgressBar
    private var script: ScriptHandler? = null
    private var question: AlertDialog? = null

    /** Our own page and script. Null until a server is known. Read on WebView's own thread. */
    @Volatile
    private var ownPage: OwnPage? = null
    private val settings by lazy { getSharedPreferences("pocket", Context.MODE_PRIVATE) }
    private var accounts = Accounts(emptyList(), null)

    /** Older versions of WebView know one session only. Changing the account then signs out. */
    private val separate by lazy { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }

    // The UI is a web app, so it needs JavaScript. Only https pages are ever opened.
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            AlertDialog.Builder(this)
                .setMessage(R.string.webview_old)
                .setPositiveButton(android.R.string.ok) { _, _ -> finish() }
                .setCancelable(false)
                .show()
            return
        }

        accounts = Accounts.decode(
            settings.getString(ACCOUNTS, null),
            settings.getString(CURRENT, null),
            settings.getString(SERVER, null),
        )
        if (separate) removeLeftovers()

        web = WebView(this).apply {
            // Has to come before anything else that touches the WebView.
            accounts.current?.let(::profileName)?.let { WebViewCompat.setProfile(this, it) }
            this.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                useWideViewPort = true
                allowFileAccess = false
                allowContentAccess = false
            }
            setBackgroundColor(getColor(R.color.background))
            webViewClient = Client()
        }
        progress = ProgressBar(this)
        val frame = FrameLayout(this).apply {
            addView(web)
            addView(progress, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
            setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or
                        WindowInsets.Type.displayCutout() or
                        WindowInsets.Type.ime(),
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                WindowInsets.CONSUMED
            }
        }
        setContentView(frame)
        start()
    }

    private fun start() {
        val owner = accounts.sharedOwner(separate)
        val held = settings.getString(SHARED, null)
        val show = {
            owner?.let { settings.edit().putString(SHARED, it).apply() }
            accounts.current?.let { open(it.server) } ?: editAccount(null)
        }
        // WebView gained or lost profiles since the last start. Another account's session is left.
        if (held != null && owner != null && held != owner) {
            clear(WebStorage.getInstance(), CookieManager.getInstance(), show)
        } else {
            show()
        }
    }

    /** Without a restart, which would lose what someone is typing. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (!::web.isInitialized) return
        val color = getColor(R.color.background)
        web.setBackgroundColor(color)
        window.setBackgroundDrawable(ColorDrawable(color))
        // Before Android 15 the system bars have colours of their own, which the icons match.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            val night = newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
            window.insetsController?.setSystemBarsAppearance(if (night) 0 else light, light)
        }
    }

    private fun open(server: String) {
        val origin = Uri.parse(server).let { "${it.scheme}://${it.encodedAuthority}" }
        val source = assets.open("pocket.js").bufferedReader().use { it.readText() }
            .replace("\"__POCKET_ORIGIN__\"", JSONObject.quote(origin))
        val page = OwnPage(server, source)
        ownPage = page
        // Signing in ends on Bitbucket's own dashboard. From there it goes on to our page.
        script?.remove()
        script = WebViewCompat.addDocumentStartJavaScript(web, page.redirect, setOf(origin))
        web.loadUrl(page.address)
    }

    /** One question at a time. A second failure replaces the first. */
    private fun AlertDialog.Builder.ask(): AlertDialog {
        question?.dismiss()
        return show().also { question = it }
    }

    /** [canStay] means that the page behind the message is still of use. OK only closes the message. */
    private fun showFailure(reason: CharSequence, canStay: Boolean = false) {
        if (isFinishing) return
        progress.visibility = View.GONE
        AlertDialog.Builder(this)
            .setTitle(R.string.load_failed)
            .setMessage(reason)
            .setPositiveButton(R.string.retry) { _, _ -> accounts.current?.let { open(it.server) } }
            .setNeutralButton(R.string.accounts) { _, _ -> showAccounts() }
            .apply { if (canStay) setNegativeButton(android.R.string.ok, null) }
            .ask()
    }

    /** Says why nothing happens, without taking the place of a form someone is filling in. */
    private fun showBlocked(url: Uri) {
        if (isFinishing || question?.isShowing == true) return
        progress.visibility = View.GONE
        AlertDialog.Builder(this)
            .setTitle(R.string.blocked_title)
            .setMessage(getString(R.string.blocked_address, blockedName(url.scheme, url.host)))
            .setPositiveButton(android.R.string.ok, null)
            .setNeutralButton(R.string.accounts) { _, _ -> showAccounts() }
            .ask()
    }

    /** The list of accounts. A tap opens one, also the current one, if its sign-in page is stuck. */
    private fun showAccounts() {
        val rows = column()
        for (account in accounts.all) {
            val choice = RadioButton(this).apply {
                text = if (account.name.isEmpty()) account.host else "${account.name}\n${account.host}"
                isChecked = account.id == accounts.current?.id
                minHeight = dp(56)
                setOnClickListener { use(account) }
            }
            val edit = flatButton(R.string.edit) { editAccount(account) }.apply {
                contentDescription = getString(R.string.edit_named, account.label)
            }
            rows.addView(
                LinearLayout(this).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(choice, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
                    addView(edit, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
                },
            )
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.accounts)
            .setView(ScrollView(this).apply { addView(rows) })
            .setPositiveButton(R.string.add_account) { _, _ -> editAccount(null) }
            .setNegativeButton(R.string.close, null)
            .ask()
    }

    /** The form for a new account, or for the given one. */
    private fun editAccount(account: Account?) {
        val name = field(InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, account?.name)
        name.setHint(R.string.name_hint)
        val address = field(InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI, account?.server)
        address.setHint(R.string.server_hint)
        val form = column().apply {
            addView(caption(R.string.server_title, address))
            addView(address)
            addView(caption(R.string.name_title, name))
            addView(name)
            if (account != null) {
                addView(flatButton(R.string.sign_out) { forget(account) { reopen(account) } })
                addView(flatButton(R.string.delete) { confirmDelete(account) })
            }
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle(if (account == null) R.string.add_account else R.string.edit_account)
            .setView(ScrollView(this).apply { addView(form) })
            .setCancelable(accounts.all.isNotEmpty())
            .setPositiveButton(R.string.save, null)
            .setNeutralButton(R.string.privacy, null)
            .apply { if (accounts.all.isNotEmpty()) setNegativeButton(R.string.cancel, null) }
            .ask()
        // Set here and not above, because those would close the form and lose what was typed.
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
            openOutside(getString(R.string.privacy_url))
        }
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val server = parseServer(address.text.toString())
            if (server == null) {
                address.error = getString(R.string.server_invalid)
            } else {
                val id = account?.id ?: UUID.randomUUID().toString()
                val changed = Account(id, name.text.toString().trim(), server)
                when {
                    account == null -> save(accounts.with(changed)).also { use(changed) }
                    // The session belongs to the old server.
                    account.server != server -> forget(account) {
                        save(accounts.with(changed))
                        reopen(changed)
                    }
                    else -> save(accounts.with(changed)).also { showAccounts() }
                }
            }
        }
    }

    private fun confirmDelete(account: Account) {
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.delete_named, account.label))
            .setMessage(R.string.delete_explained)
            .setPositiveButton(R.string.delete) { _, _ ->
                val onScreen = account.id == accounts.current?.id
                forget(account) {
                    save(accounts.without(account.id))
                    if (onScreen) recreate() else showAccounts()
                }
            }
            .setNegativeButton(R.string.cancel, null)
            .ask()
    }

    /** After its session ended. The account on screen stays the same one. */
    private fun reopen(account: Account) =
        if (account.id == accounts.current?.id) use(account) else showAccounts()

    /** Opens the account in a new WebView, so that no page of another one stays within reach. */
    private fun use(account: Account) {
        val leaving = accounts.current
        cookiesOf(leaving).flush()
        val change = {
            save(accounts.choose(account.id))
            recreate()
        }
        if (separate || leaving == null || leaving.id == account.id) change() else forget(leaving, change)
    }

    private fun save(changed: Accounts) {
        accounts = changed
        settings.edit()
            .putString(ACCOUNTS, changed.encode())
            .putString(CURRENT, changed.current?.id)
            .remove(SERVER)
            .apply()
    }

    private fun dp(size: Int) = (size * resources.displayMetrics.density).toInt()

    private fun column() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(8), dp(20), 0)
    }

    private fun field(type: Int, value: String?) = EditText(this).apply {
        id = View.generateViewId()
        inputType = type
        setText(value)
    }

    private fun caption(label: Int, field: EditText) = TextView(this).apply {
        setText(label)
        labelFor = field.id
    }

    private fun flatButton(label: Int, action: () -> Unit) =
        Button(this, null, android.R.attr.borderlessButtonStyle).apply {
            setText(label)
            setOnClickListener { action() }
        }

    private fun openOutside(address: String?) {
        val url = Uri.parse(address ?: return)
        if (url.scheme != "https" && url.scheme != "http") return
        val intent = Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE)
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show()
        }
    }

    /** The part of WebView that holds the session of this account. Null is the shared one. */
    private fun profileName(account: Account): String? =
        if (separate && account.id != Accounts.FIRST) PROFILE + account.id else null

    private fun cookiesOf(account: Account?): CookieManager =
        account?.let(::profileName)?.let { ProfileStore.getInstance().getOrCreateProfile(it).cookieManager }
            ?: CookieManager.getInstance()

    /** Ends the session of this account on the phone, including that of a sign-in service. */
    private fun forget(account: Account, then: () -> Unit) {
        question?.dismiss()
        val isCurrent = account.id == accounts.current?.id
        // Then the only session there is belongs to another account.
        if (!separate && !isCurrent) return then()
        val name = profileName(account)
        // A session that was not used since the app started can go as a whole.
        if (name != null && deleteProfile(name)) return then()
        // A page that still runs could sign in again while its session is being removed.
        if (isCurrent) {
            web.stopLoading()
            web.loadUrl("about:blank")
        }
        val storage = name?.let { ProfileStore.getInstance().getOrCreateProfile(it).webStorage }
        clear(storage ?: WebStorage.getInstance(), cookiesOf(account), then, isCurrent)
    }

    private fun clear(storage: WebStorage, cookies: CookieManager, then: () -> Unit, cache: Boolean = true) {
        storage.deleteAllData()
        if (cache) web.clearCache(true)
        cookies.removeAllCookies {
            cookies.flush()
            if (!isDestroyed) then()
        }
    }

    /** False if WebView has it in memory. Then it only goes after the next start of the app. */
    private fun deleteProfile(name: String) = try {
        ProfileStore.getInstance().deleteProfile(name)
        true
    } catch (_: IllegalStateException) {
        false
    }

    /** What is left of deleted accounts. */
    private fun removeLeftovers() {
        val known = accounts.all.mapNotNull(::profileName)
        ProfileStore.getInstance().allProfileNames
            .filter { it.startsWith(PROFILE) && it !in known }
            .forEach(::deleteProfile)
    }

    override fun onStop() {
        super.onStop()
        cookiesOf(accounts.current).flush()
    }

    /** Android rebuilds the app, for example for another text size. Without this the old page runs on. */
    override fun onDestroy() {
        question?.dismiss()
        if (::web.isInitialized) {
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    @Deprecated("The predictive back gesture is switched off in the manifest.")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) {
            web.goBack()
        } else if (::web.isInitialized && web.url?.let { Uri.parse(it).path?.endsWith("/dashboard") } == false) {
            // Stuck on a sign-in page, where the app has no button of its own.
            showAccounts()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    private inner class Client : WebViewClient() {
        /** A sign-in page was on screen, and its history is still there. */
        private var beenAway = false

        /** What the page loads besides itself. Filled on WebView's own thread. */
        private val parts: MutableSet<String> = ConcurrentHashMap.newKeySet()

        /** This page has been told that the phone does not trust the server. */
        private var saidUntrusted = false

        /** True keeps the WebView where it is. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (url.scheme == "https") return false
            if (!request.isForMainFrame) return true
            if (url.scheme != "pocket") {
                showBlocked(url)
            } else if (request.hasGesture()) {
                when (url.host) {
                    // Only our own page. A sign-in page has no business here.
                    "accounts" -> if (ownPage?.isShownAt(view.url) == true) showAccounts()
                    "open" -> openOutside(url.getQueryParameter("url"))
                }
            }
            return true
        }

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? {
            val address = request.url.toString()
            if (request.isForMainFrame) parts.remove(address) else parts.add(address)
            val file = ownPage?.fileFor(address) ?: return null
            val headers = mapOf("Content-Security-Policy" to file.policy, "Cache-Control" to "no-store")
            return WebResourceResponse(file.type, "utf-8", 200, "OK", headers, file.text.byteInputStream())
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            progress.visibility = View.VISIBLE
            parts.clear()
            saidUntrusted = false
            if (ownPage?.isShownAt(url) != true) beenAway = true
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            progress.visibility = View.GONE
        }

        override fun onPageFinished(view: WebView, url: String) {
            progress.visibility = View.GONE
            // Back from signing in, Back must not lead to the sign-in pages again. view.url as well,
            // because this can arrive late, when the next page is already on its way.
            val page = ownPage ?: return
            if (beenAway && page.isShownAt(url) && page.isShownAt(view.url)) {
                view.clearHistory()
                beenAway = false
            }
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError,
        ) {
            if (!request.isForMainFrame) return
            val offline = error.errorCode in listOf(ERROR_HOST_LOOKUP, ERROR_CONNECT, ERROR_TIMEOUT, ERROR_IO)
            showFailure(if (offline) getString(R.string.no_connection) else error.description)
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            val isPart = error.url in parts
            if (isPart) {
                // A picture or script with a bad certificate is left out, and the page stays. Not so
                // on our own page: it comes from the app, so the first to ask the server is the
                // interface, and all it can say is that there is no connection. It asks again every
                // few seconds, so once is enough, and never in place of a form that someone is
                // filling in.
                val page = ownPage ?: return
                if (!page.isShownAt(view.url) || !page.isOnServer(error.url)) return
                if (saidUntrusted || question?.isShowing == true) return
            }
            saidUntrusted = true
            showFailure(getString(R.string.bad_certificate), canStay = isPart)
        }

        /** Android took the memory of the page away. Without this the whole app would end. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private companion object {
        const val ACCOUNTS = "accounts"
        const val CURRENT = "current"

        /** Whose session WebView's shared store holds. */
        const val SHARED = "shared"

        /** From before there were several accounts. */
        const val SERVER = "server"
        const val PROFILE = "account-"
    }
}
