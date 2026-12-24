package io.github.sapn95.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OwnPageTest {
    private val page = OwnPage("https://git.example.com/bitbucket", "the script")

    @Test
    fun answersForItsTwoAddresses() {
        assertEquals("text/html", page.fileFor(page.address + "#/repos")?.type)
        assertEquals("the script", page.fileFor("https://git.example.com/bitbucket/dashboard?pocket.js")?.text)
    }

    @Test
    fun knowsWhenItIsShown() {
        assertTrue(page.isShownAt(page.address))
        assertTrue(page.isShownAt(page.address + "#/repos"))
        assertFalse(page.isShownAt("https://git.example.com/bitbucket/dashboard"))
        assertFalse(page.isShownAt(null))
    }

    @Test
    fun knowsWhatIsOnTheServerItself() {
        listOf(
            "https://git.example.com/bitbucket/rest/api/latest/dashboard/pull-requests?state=OPEN",
            "https://git.example.com/bitbucket/login?next=/dashboard",
            // A certificate belongs to host and port, whatever the path.
            "https://git.example.com/elsewhere",
        ).forEach { assertTrue(it, page.isOnServer(it)) }
        listOf(
            "https://cdn.example.com/picture.png",
            "https://git.example.com.example.org/bitbucket/rest/api/latest/repos",
            "https://git.example.com:8443/bitbucket/rest/api/latest/repos",
            "http://git.example.com/bitbucket/rest/api/latest/repos",
            "",
        ).forEach { assertFalse(it, page.isOnServer(it)) }
        assertFalse(page.isOnServer(null))

        val other = OwnPage("https://example.com:8443", "the script")
        assertTrue(other.isOnServer("https://example.com:8443/rest/api/latest/repos"))
        assertFalse(other.isOnServer("https://example.com/rest/api/latest/repos"))
        assertFalse(other.isOnServer("https://example.com:84430/rest/api/latest/repos"))
    }

    @Test
    fun leavesEverythingElseToTheServer() {
        listOf(
            "https://git.example.com/bitbucket/dashboard",
            "https://git.example.com/bitbucket/login?next=/dashboard",
            "https://git.example.com/bitbucket/rest/api/latest/repos",
            "https://other.example.com/bitbucket/dashboard?pocket",
        ).forEach { assertNull(it, page.fileFor(it)) }
        assertTrue(page.redirect.contains("location.replace(\"${page.address}\")"))
    }
}
