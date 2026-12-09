package shop.domain

data class Order(
    val id: Long,
    val customer: String,
    val total: Long,
    var status: Status = Status.NEW,
)

enum class Status {
    NEW,
    PLACED,
}
