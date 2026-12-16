package app

import io.ktor.server.application.*
import io.ktor.server.response.*
import io.ktor.server.routing.*

fun Application.configureRouting() {
    routing {
        get("/health") {
            call.respond("ok")
        }
        route("/api/v1") {
            messageRoutes()
        }
    }
}
