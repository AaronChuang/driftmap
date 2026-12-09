from sqlmodel import Session, select

from app.models import Order


def get_order(*, session: Session, id: int) -> Order | None:
    statement = select(Order).where(Order.id == id)
    return session.exec(statement).first()
