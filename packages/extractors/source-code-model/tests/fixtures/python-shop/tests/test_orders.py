from app.crud import get_order


def test_get_order():
    assert get_order is not None
