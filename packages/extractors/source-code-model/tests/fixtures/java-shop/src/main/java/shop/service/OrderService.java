package shop.service;

import java.util.List;
import shop.domain.Order;

public interface OrderService {
    Order find(long id);

    Order place(Order order);

    List<Order> byCustomer(String customer);
}
