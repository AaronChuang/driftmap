package shop.client

import org.springframework.stereotype.Component
import org.springframework.web.client.RestTemplate

@Component
class PaymentClient {
    private val rest = RestTemplate()

    fun charge(amount: Long): String? = rest.postForObject("$PAYMENTS/charges", amount, String::class.java)

    companion object {
        private const val PAYMENTS = "https://payments.example.com"
    }
}
