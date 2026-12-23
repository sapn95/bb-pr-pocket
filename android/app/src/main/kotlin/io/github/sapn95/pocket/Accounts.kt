package io.github.sapn95.pocket

/** A server and a sign-in of its own. The name is only for the person using the phone. */
data class Account(val id: String, val name: String, val server: String) {
    val host get() = server.removePrefix("https://")
    val label get() = name.ifEmpty { host }
}

/** All accounts, in the order they were added, and the one on screen. */
data class Accounts(val all: List<Account>, private val chosen: String?) {
    val current get() = all.find { it.id == chosen } ?: all.firstOrNull()

    /** Whose session the shared store holds: with profiles the first one's, else the one on screen. */
    fun sharedOwner(separate: Boolean) = if (separate) FIRST else current?.id

    /** Adds the account, or replaces the one with the same id. */
    fun with(account: Account) =
        if (all.any { it.id == account.id }) {
            copy(all = all.map { if (it.id == account.id) account else it })
        } else {
            copy(all = all + account)
        }

    fun without(id: String) = copy(all = all.filter { it.id != id })

    fun choose(id: String) = copy(chosen = id)

    /** One line for each account. The name comes last and holds neither tabs nor line breaks. */
    fun encode() = all.joinToString("\n") { "${it.id}\t${it.server}\t${it.name.replace(Regex("\\s+"), " ").trim()}" }

    companion object {
        /** The account from before there were several. It keeps the session it already has. */
        const val FIRST = "default"

        fun decode(text: String?, chosen: String?, onlyServer: String?): Accounts {
            val all = text.orEmpty().lines().mapNotNull { line ->
                val parts = line.split("\t", limit = 3)
                val server = parts.getOrNull(1)?.let(::parseServer)
                if (parts.size == 3 && server != null) Account(parts[0], parts[2], server) else null
            }
            val old = onlyServer?.let(::parseServer)?.let { Account(FIRST, "", it) }
            return Accounts(all.ifEmpty { listOfNotNull(old) }, chosen)
        }
    }
}
