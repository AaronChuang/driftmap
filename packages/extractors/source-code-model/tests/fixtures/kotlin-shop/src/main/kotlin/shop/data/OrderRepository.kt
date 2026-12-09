package shop.data

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import shop.domain.Order

interface OrderRepository : JpaRepository<Order, Long> {
    @Query("select o from Order o where o.customer = ?1")
    fun findByCustomer(customer: String): List<Order>
}
