package io.github.sapn95.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerTest {
    @Test
    fun acceptsWhatPeoplePaste() {
        mapOf(
            " git.example.com " to "https://git.example.com",
            "https://Git.example.com/dashboard" to "https://git.example.com",
            "https://example.com:8443/bitbucket/" to "https://example.com:8443/bitbucket",
            "https://example.com:443" to "https://example.com",
        ).forEach { (typed, server) -> assertEquals(server, parseServer(typed)) }
    }

    @Test
    fun cutsAPastedPageDownToTheServer() {
        val pages = listOf(
            "projects/EX/repos/demo/browse", "users/ann/repos/demo", "repos?visibility=public", "dashboard",
            "login?next=/dashboard", "plugins/servlet/x", "admin", "account", "profile", "scm/ex/demo.git",
            "rest/api/latest/repos",
        )
        for (server in listOf("https://example.com", "https://example.com/bitbucket", "https://example.com/git/bitbucket")) {
            pages.forEach { assertEquals(it, server, parseServer("$server/$it")) }
        }
        for (own in listOf("", "/dashboard", "/projects/EX")) {
            assertEquals("https://example.com/scm", parseServer("https://example.com/scm$own"))
        }
        // Only a whole segment counts.
        assertEquals("https://example.com/projects-git", parseServer("https://example.com/projects-git/"))
    }

    @Test
    fun namesWhatWasBlocked() {
        assertEquals("http://sso.example.com", blockedName("http", "sso.example.com"))
        assertEquals("mailto:", blockedName("mailto", null))
    }

    @Test
    fun refusesEverythingElse() {
        listOf("", "http://git.example.com", "javascript:alert(1)", "https://user@git.example.com", "a b", "a.example:70000")
            .forEach { assertNull(it, parseServer(it)) }
    }
}
