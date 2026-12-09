package shop.web

import org.springframework.web.bind.annotation.*
import shop.domain.Order
import shop.service.OrderService

@RestController
@RequestMapping(OrderController.BASE)
class OrderController(private val orders: OrderService) {
    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): Order = orders.find(id)

    @PostMapping
    fun place(@RequestBody order: Order): Order {
        return orders.place(order)
    }

    companion object {
        const val BASE = "/api/orders"
    }
}
