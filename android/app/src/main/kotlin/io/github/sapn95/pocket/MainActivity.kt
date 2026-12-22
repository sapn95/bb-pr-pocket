package io.github.sapn95.pocket

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** Opens the server's dashboard and injects the shared UI into it. Everything else is in ui/. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var script: ScriptHandler? = null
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
        val frame = FrameLayout(this).apply {
            addView(web)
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
        script?.remove()
        script = WebViewCompat.addDocumentStartJavaScript(web, source, setOf(origin))
        web.loadUrl("$server/dashboard")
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
            .show()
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

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError,
        ) {
            if (!request.isForMainFrame || isFinishing) return
            AlertDialog.Builder(this@MainActivity)
                .setTitle(R.string.load_failed)
                .setMessage(error.description)
                .setPositiveButton(R.string.retry) { _, _ -> view.reload() }
                .setNeutralButton(R.string.change_server) { _, _ -> askForServer() }
                .show()
        }
    }

    private companion object {
        const val SERVER = "server"
    }
}
