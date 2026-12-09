import requests

from app.core.config import settings


class PaymentClient:
    def charge(self, amount: float) -> dict:
        response = requests.post(f"{settings.PAYMENTS_URL}/charges", json={"amount": amount})
        return response.json()
