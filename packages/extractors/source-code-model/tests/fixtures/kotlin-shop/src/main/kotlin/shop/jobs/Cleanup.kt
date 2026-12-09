package shop.jobs

import org.springframework.scheduling.annotation.Scheduled
import shop.data.OrderRepository

class Cleanup(private val repository: OrderRepository) {
    @Scheduled(cron = "0 0 * * * *")
    fun purge() {
        repository.deleteAll()
    }
}
