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
