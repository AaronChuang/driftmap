package shop.jobs;

import org.springframework.scheduling.annotation.Scheduled;
import shop.data.OrderRepository;

public class Cleanup {
    private final OrderRepository repository;

    Cleanup(OrderRepository repository) {
        this.repository = repository;
    }

    @Scheduled(cron = "0 0 * * * *")
    void purge() {
        repository.deleteAll();
    }
}
