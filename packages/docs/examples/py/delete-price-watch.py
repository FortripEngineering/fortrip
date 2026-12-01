# Stop a price watch: no more drop emails.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above), and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

response = httpx.delete(
    "https://api.fortrip.ai/v1/price-watches/pw_Tn6rB2xW9kQ4mL7cV3Zs",
    headers={"Authorization": f"Bearer {token}"},
    timeout=60,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
result = response.json()
print(json.dumps(result, indent=2))
