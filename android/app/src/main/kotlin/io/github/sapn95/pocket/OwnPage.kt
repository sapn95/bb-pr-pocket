package io.github.sapn95.pocket

/**
 * The page that holds the shared UI. The app answers for this one address on the server's
 * origin itself, so the UI may use the session, and Bitbucket's heavy dashboard is not loaded.
 */
class OwnPage(server: String, private val script: String) {
    class File(val type: String, val text: String, val policy: String)

    val address = "$server/dashboard?pocket"
    private val scriptAddress = "$server/dashboard?pocket.js"

    /** Scheme, host and port. A certificate belongs to these, whatever the path. */
    private val origin = "https://" + server.removePrefix("https://").substringBefore('/')

    /** Runs on every page of the server, and leaves all but the dashboard alone. */
    val redirect = """
        if (window.top === window && location.pathname.replace(/\/$/, "") === new URL("$server/dashboard").pathname &&
            location.search !== "?pocket") location.replace("$address");
    """.trimIndent()

    /** Whether this is our page, at whatever place inside it. */
    fun isShownAt(url: String?) = url?.substringBefore('#') == address

    /** Whether this address is on the server itself, where the interface sends what it asks. */
    fun isOnServer(url: String?) = url?.startsWith("$origin/") == true

    fun fileFor(url: String): File? = when (url.substringBefore('#')) {
        address -> File("text/html", HTML, POLICY)
        scriptAddress -> File("text/javascript", script, POLICY)
        else -> null
    }

    private companion object {
        const val HTML = "<!doctype html><html><head><meta charset=\"utf-8\"></head><body>" +
            "<script src=\"?pocket.js\"></script></body></html>"
        const val POLICY = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; " +
            "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }
}
