package shop.web;

import java.util.List;
import org.springframework.web.bind.annotation.*;
import shop.domain.Order;
import shop.service.OrderService;

@RestController
@RequestMapping(OrderController.BASE)
public class OrderController {
    static final String BASE = "/api/orders";

    private final OrderService orders;

    public OrderController(OrderService orders) {
        this.orders = orders;
    }

    @GetMapping("/{id}")
    public Order get(@PathVariable long id) {
        return orders.find(id);
    }

    @PostMapping
    public Order place(@RequestBody Order order) {
        return orders.place(order);
    }

    @RequestMapping(path = "/search", method = RequestMethod.GET)
    public List<Order> search(String customer) {
        return orders.byCustomer(customer);
    }
}
