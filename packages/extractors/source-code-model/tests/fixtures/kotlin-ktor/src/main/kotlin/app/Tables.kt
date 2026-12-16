package app

import org.jetbrains.exposed.v1.core.Table

object MessagesTable : Table("messages") {
    val sessionId = varchar("session_id", 36)
    val text = varchar("text", 2000)
}

object Drafts : Table() {
    val text = varchar("text", 2000)
}
