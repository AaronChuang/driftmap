from enum import Enum

from sqlmodel import Field, Relationship, SQLModel


class Status(str, Enum):
    NEW = "new"
    PLACED = "placed"


class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    email: str
    orders: list["Order"] = Relationship(back_populates="owner")


class OrderCreate(SQLModel):
    total: float


class Order(OrderCreate, table=True):
    __tablename__ = "orders"

    id: int | None = Field(default=None, primary_key=True)
    status: Status = Status.NEW
    owner_id: int = Field(foreign_key="user.id")
    owner: User | None = Relationship(back_populates="orders")
