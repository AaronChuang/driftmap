package shop.service;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import shop.client.PaymentClient;
import shop.data.OrderRepository;
import shop.domain.Order;
import shop.domain.Status;

@Service
public class DefaultOrderService implements OrderService {
    private final OrderRepository repository;
    private final PaymentClient payments;
    private final JdbcTemplate jdbc;
    private Order last;

    public DefaultOrderService(OrderRepository repository, PaymentClient payments, JdbcTemplate jdbc) {
        this.repository = repository;
        this.payments = payments;
        this.jdbc = jdbc;
    }

    @Override
    public Order find(long id) {
        return repository.findById(id).orElseThrow();
    }

    @Override
    public Order place(Order order) {
        order.status = Status.PLACED;
        var receipt = payments.charge(order.total);
        order.receipt = receipt;
        last = order;
        repository.save(order);
        jdbc.update("update order_counts set placed = placed + 1 where customer = ?", order.customer);
        return order;
    }

    @Override
    public List<Order> byCustomer(String customer) {
        return repository.findByCustomer(customer);
    }
}
