package shop.service

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import shop.audit.LegacyAudit
import shop.client.PaymentClient
import shop.data.OrderRepository
import shop.domain.Order
import shop.domain.Status

interface OrderService {
    fun find(id: Long): Order
    fun place(order: Order): Order
}

@Service
class DefaultOrderService(
    private val repository: OrderRepository,
    private val payments: PaymentClient,
    private val jdbc: JdbcTemplate,
) : OrderService {
    override fun find(id: Long): Order = repository.findById(id).orElseThrow()

    override fun place(order: Order): Order {
        order.status = Status.PLACED
        val customer = normalize(order.customer)
        payments.charge(order.total)
        repository.save(order)
        jdbc.update("update order_counts set placed = placed + 1 where customer = ?", customer)
        LegacyAudit.record("placed")
        return order
    }
}
