package app

import io.ktor.server.auth.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import org.koin.ktor.ext.inject

class MessageRepository {
    fun findBySession(sessionId: String): List<String> = listOf(sessionId)
    fun deleteAll(): Int = 0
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
