# Watch the price of an offer: the user is emailed once if it drops.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token, and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

body = {
  "offerId": "off_Bz6yN1cD5fGh8JkM2pQs"
}

response = httpx.post(
    "https://api.fortrip.ai/v1/price-watches",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    json=body,
    timeout=60,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
result = response.json()
print(json.dumps(result, indent=2))
