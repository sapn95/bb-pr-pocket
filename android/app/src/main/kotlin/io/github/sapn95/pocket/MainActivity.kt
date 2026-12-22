package io.github.sapn95.pocket

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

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

        web = WebView(this).apply {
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

        val server = settings.getString(SERVER, null)
        if (server == null) askForServer() else open(server)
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
    private fun AlertDialog.Builder.ask() {
        question?.dismiss()
        question = show()
    }

    private fun showFailure(reason: CharSequence) {
        if (isFinishing) return
        progress.visibility = View.GONE
        AlertDialog.Builder(this)
            .setTitle(R.string.load_failed)
            .setMessage(reason)
            .setPositiveButton(R.string.retry) { _, _ -> settings.getString(SERVER, null)?.let(::open) }
            .setNeutralButton(R.string.change_server) { _, _ -> askForServer() }
            .ask()
    }

    private fun askForServer() {
        val current = settings.getString(SERVER, null)
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setHint(R.string.server_hint)
            setText(current)
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.server_title)
            .setView(input)
            .setCancelable(current != null)
            .setPositiveButton(R.string.open) { _, _ ->
                val server = parseServer(input.text.toString())
                if (server == null) {
                    Toast.makeText(this, R.string.server_invalid, Toast.LENGTH_LONG).show()
                    askForServer()
                } else {
                    if (server != current) forgetSession()
                    settings.edit().putString(SERVER, server).apply()
                    open(server)
                }
            }
            .setNeutralButton(R.string.privacy) { _, _ ->
                openOutside(getString(R.string.privacy_url))
                askForServer()
            }
            .apply { if (current != null) setNegativeButton(R.string.cancel, null) }
            .ask()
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

    private fun forgetSession() {
        CookieManager.getInstance().removeAllCookies(null)
        WebStorage.getInstance().deleteAllData()
        web.clearCache(true)
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush()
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
            askForServer()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    private inner class Client : WebViewClient() {
        /** True keeps the WebView where it is. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.scheme == "pocket" && request.isForMainFrame) {
                when (request.url.host) {
                    "server" -> askForServer()
                    "open" -> if (request.hasGesture()) openOutside(request.url.getQueryParameter("url"))
                }
            }
            return request.url.scheme != "https"
        }

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? {
            val file = ownPage?.fileFor(request.url.toString()) ?: return null
            val headers = mapOf("Content-Security-Policy" to file.policy, "Cache-Control" to "no-store")
            return WebResourceResponse(file.type, "utf-8", 200, "OK", headers, file.text.byteInputStream())
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            progress.visibility = View.VISIBLE
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            progress.visibility = View.GONE
        }

        override fun onPageFinished(view: WebView, url: String) {
            progress.visibility = View.GONE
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
            showFailure(getString(R.string.bad_certificate))
        }

        /** Android took the memory of the page away. Without this the whole app would end. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private companion object {
        const val SERVER = "server"
    }
}
