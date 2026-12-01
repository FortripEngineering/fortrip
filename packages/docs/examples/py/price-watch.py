# Watch a stay's price: Fortrip emails the user a button to pay when it drops.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above), and httpx.
import json
import os

import httpx

token = os.environ["FORTRIP_TOKEN"]

body = {
  "hotelId": "htl_Qm3xK9vT2pLw7Hn4Rb8Z",
  "stay": {
    "checkIn": "2027-03-10",
    "checkOut": "2027-03-12",
    "rooms": [
      {
        "adults": 2,
        "childrenAges": []
      }
    ]
  },
  "filters": {
    "requireFreeCancellation": True
  },
  "rooms": [
    {
      "guests": [
        {
          "firstName": "Ada",
          "lastName": "Lovelace"
        }
      ]
    }
  ],
  "contact": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "phone": "+14155550132"
  }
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
