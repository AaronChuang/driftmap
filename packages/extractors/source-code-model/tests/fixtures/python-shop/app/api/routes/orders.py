from fastapi import APIRouter, BackgroundTasks

from app import crud
from app.api.deps import CurrentUser, SessionDep
from app.clients.notify import notify_placed
from app.models import Order, OrderCreate
from app.services.orders import OrderService

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("/{id}")
def read_order(session: SessionDep, current_user: CurrentUser, id: int) -> Order | None:
    return crud.get_order(session=session, id=id)


@router.post("/")
def place_order(session: SessionDep, current_user: CurrentUser, order_in: OrderCreate, tasks: BackgroundTasks) -> Order:
    service = OrderService(session)
    order = service.place(order_in, current_user)
    tasks.add_task(notify_placed, order.id)
    return order
