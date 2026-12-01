#!/usr/bin/env bash
# Watch a stay's price: Fortrip emails the user a button to pay when it drops.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/price-watches" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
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
    "requireFreeCancellation": true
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
JSON
