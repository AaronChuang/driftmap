from sqlmodel import Session, text

from app.clients.payments import PaymentClient
from app.models import Order, OrderCreate, Status, User


class OrderService:
    def __init__(self, session: Session):
        self.session = session
        self.payments = PaymentClient()

    def place(self, order_in: OrderCreate, user: User) -> Order:
        order = Order.model_validate(order_in)
        order.status = Status.PLACED
        self.payments.charge(order.total)
        self.session.add(order)
        self.session.commit()
        self.session.execute(text("update order_counts set placed = placed + 1 where owner_id = :id"), {"id": user.id})
        return order
