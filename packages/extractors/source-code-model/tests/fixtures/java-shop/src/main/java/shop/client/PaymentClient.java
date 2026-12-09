package shop.client;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

@Component
public class PaymentClient {
    private static final String PAYMENTS = "https://payments.example.com";

    private final RestTemplate rest = new RestTemplate();

    public String charge(long amount) {
        return rest.postForObject(PAYMENTS + "/charges", amount, String.class);
    }
}
