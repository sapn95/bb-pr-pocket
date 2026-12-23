package io.github.sapn95.pocket

import java.net.URI

/** First segments of Bitbucket's own paths. What comes before one of them is the context path. */
private val ROUTES = setOf(
    "projects", "users", "repos", "dashboard", "login", "plugins",
    "admin", "account", "profile", "rest",
)

/** Turns what someone types or pastes into `https://host[:port][/context]`, or null. */
fun parseServer(typed: String): String? {
    val text = typed.trim()
    val uri = runCatching { URI(if ("://" in text) text else "https://$text") }.getOrNull()
    if (uri?.scheme?.lowercase() != "https" || uri.host == null || uri.userInfo != null) return null
    if (uri.port != -1 && uri.port !in 1..65535) return null
    val port = if (uri.port == -1 || uri.port == 443) "" else ":${uri.port}"
    val path = uri.rawPath.orEmpty().split('/').filter { it.isNotEmpty() }
    // Some servers live under /scm themselves. Only the address for git clone has it as a route.
    val isClone = path.lastOrNull().orEmpty().endsWith(".git")
    val context = path
        .takeWhile { it.lowercase() !in ROUTES && !(isClone && it == "scm") }
        .joinToString("") { "/$it" }
    return "https://${uri.host.lowercase()}$port$context"
}

/** Enough to tell what was blocked, without the path and query, which may hold a token. */
fun blockedName(scheme: String?, host: String?) = if (host.isNullOrEmpty()) "$scheme:" else "$scheme://$host"
