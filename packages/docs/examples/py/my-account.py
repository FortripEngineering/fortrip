# Redeem a code the user gave, and read their coupons, points and invite link.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token, and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

body = {
  "redeem": "SPRING15"
}

response = httpx.post(
    "https://api.fortrip.ai/v1/account",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    json=body,
    timeout=60,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
result = response.json()
print(json.dumps(result, indent=2))
