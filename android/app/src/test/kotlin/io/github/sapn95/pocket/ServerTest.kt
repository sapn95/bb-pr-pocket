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
    fun refusesEverythingElse() {
        listOf("", "http://git.example.com", "javascript:alert(1)", "https://user@git.example.com", "a b", "a.example:70000")
            .forEach { assertNull(it, parseServer(it)) }
    }
}
