package io.github.sapn95.pocket

import java.net.URI

/** Turns what someone types or pastes into `https://host[:port][/context]`, or null. */
fun parseServer(typed: String): String? {
    val text = typed.trim()
    val uri = runCatching { URI(if ("://" in text) text else "https://$text") }.getOrNull()
    if (uri?.scheme?.lowercase() != "https" || uri.host == null || uri.userInfo != null) return null
    if (uri.port != -1 && uri.port !in 1..65535) return null
    val port = if (uri.port == -1 || uri.port == 443) "" else ":${uri.port}"
    val context = uri.rawPath.orEmpty().trimEnd('/').removeSuffix("/dashboard").trimEnd('/')
    return "https://${uri.host.lowercase()}$port$context"
}
