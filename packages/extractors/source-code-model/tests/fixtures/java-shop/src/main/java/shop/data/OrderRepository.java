package shop.data;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import shop.domain.Order;

public interface OrderRepository extends JpaRepository<Order, Long> {
    @Query("select o from Order o where o.customer = ?1")
    List<Order> findByCustomer(String customer);
}
