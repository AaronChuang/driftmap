package app

import io.ktor.server.auth.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import org.jetbrains.exposed.v1.jdbc.*
import org.koin.ktor.ext.inject

class MessageRepository {
    fun findBySession(sessionId: String): List<String> =
        MessagesTable.selectAll().where { MessagesTable.sessionId eq sessionId }.map { it[MessagesTable.text] }

    fun deleteAll(): Int = MessagesTable.deleteAll()

    fun saveDraft(text: String) {
        Drafts.insert {
            it[Drafts.text] = text
        }
    }
}

fun Route.messageRoutes() {
    val messages by inject<MessageRepository>()

    authenticate("auth-jwt") {
        get("/sessions/{sessionId}/messages") {
            val id = call.parameters["sessionId"] ?: ""
            call.respond(messages.findBySession(id))
        }
        route("/messages") {
            delete {
                call.respond(messages.deleteAll())
            }
        }
    }
}
