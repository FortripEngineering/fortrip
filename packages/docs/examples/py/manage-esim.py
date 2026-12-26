# Stop the data of an eSIM that is on a phone.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token, and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

body = {
  "action": "pause"
}

response = httpx.post(
    "https://api.fortrip.ai/v1/esims/itm_JapanEsim10000000000/manage",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    json=body,
    timeout=60,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
result = response.json()
print(json.dumps(result, indent=2))
