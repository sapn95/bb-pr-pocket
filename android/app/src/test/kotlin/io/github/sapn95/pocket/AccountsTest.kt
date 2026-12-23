package io.github.sapn95.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AccountsTest {
    private val work = Account("a", "Work", "https://git.example.com")
    private val other = Account("b", "", "https://git.example.org/bitbucket")
    private val both = Accounts(listOf(work, other), "b")

    @Test
    fun readsBackWhatItWrote() {
        assertEquals(both, Accounts.decode(both.encode(), "b", null))
        val odd = both.with(work.copy(name = "My\twork\n account "))
        assertEquals("My work account", Accounts.decode(odd.encode(), "a", null).current?.name)
    }

    @Test
    fun keepsTheServerFromBeforeThereWereAccounts() {
        val moved = Accounts.decode(null, null, "https://git.example.com")
        assertEquals(Account(Accounts.FIRST, "", "https://git.example.com"), moved.current)
        assertEquals(both, Accounts.decode(both.encode(), "b", "https://old.example.com"))
    }

    @Test
    fun knowsWhoseSessionTheSharedStoreHolds() {
        assertEquals(Accounts.FIRST, both.sharedOwner(separate = true))
        assertEquals("b", both.sharedOwner(separate = false))
        assertNull(Accounts(emptyList(), null).sharedOwner(separate = false))
    }

    @Test
    fun ignoresBrokenLines() {
        assertNull(Accounts.decode("nonsense\nx\thttp://plain.example.com\t", null, null).current)
    }

    @Test
    fun addsChangesAndRemoves() {
        assertEquals(both, Accounts(listOf(work), null).with(other).choose("b"))
        assertEquals("Job", both.with(work.copy(name = "Job")).choose("a").current?.label)
        // Without the one on screen, the first of the others takes over.
        assertEquals(work, both.without("b").current)
        assertNull(both.without("a").without("b").current)
        assertEquals("git.example.org/bitbucket", other.label)
    }
}
