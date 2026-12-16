# Read an order, and print its payment link when it awaits payment.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token, and httpx.
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

response = httpx.get(
    "https://api.fortrip.ai/v1/orders/ord_Wr4tY7uI0oPa3SdF6gHj",
    headers={"Authorization": f"Bearer {token}"},
    timeout=60,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
order = response.json()
payment = order.get("payment") or {}
link = payment.get("url")
if order.get("status") != "awaiting_payment" or payment.get("status") != "unpaid" or not link:
    raise SystemExit("The order has no payment link: it is not awaiting payment, or read it again.")
print(link)
