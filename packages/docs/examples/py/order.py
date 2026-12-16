# Order a hotel and an eSIM together. This creates a real order. Get approval first.
# It can take a couple of minutes. A call that timed out is safe to send again:
# https://docs.fortrip.ai/api#retries
# Needs FORTRIP_TOKEN, a Fortrip API key or access token, and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

me = httpx.get("https://api.fortrip.ai/v1/me", headers={"Authorization": f"Bearer {token}"}, timeout=60)
me.raise_for_status()
if me.json().get("tier") != "standard":
    raise SystemExit("Use a standard credential for this example.")

body = {
  "contact": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "phone": "+14155550132"
  },
  "items": [
    {
      "offerId": "off_Bz6yN1cD5fGh8JkM2pQs",
      "hotel": {
        "rooms": [
          {
            "guests": [
              {
                "firstName": "Ada",
                "lastName": "Lovelace"
              },
              {
                "firstName": "Charles",
                "lastName": "Babbage"
              }
            ]
          }
        ]
      }
    },
    {
      "offerId": "off_JapanEsim03GB0000000"
    }
  ]
}

response = httpx.post(
    "https://api.fortrip.ai/v1/orders",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    json=body,
    timeout=180,
)
if response.is_error:
    raise SystemExit(f"HTTP {response.status_code}: {response.text}")
result = response.json()
print(json.dumps(result, indent=2))
