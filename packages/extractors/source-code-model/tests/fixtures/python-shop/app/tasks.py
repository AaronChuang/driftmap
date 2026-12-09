from celery import shared_task
from sqlmodel import Session, delete

from app.core.db import engine
from app.models import Order, Status


@shared_task
def purge() -> None:
    with Session(engine) as session:
        session.exec(delete(Order).where(Order.status == Status.NEW))
