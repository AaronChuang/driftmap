package shop.domain;

import java.util.List;

public class Order {
    public long id;
    public String customer;
    public long total;
    public String receipt;
    public Status status;
    public List<OrderLine> lines;
}
