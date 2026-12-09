import httpx

NOTIFY_URL = "https://notify.example.com/events"


async def notify_placed(order_id: int) -> None:
    async with httpx.AsyncClient() as client:
        await client.post(NOTIFY_URL, json={"order": order_id})
