#!/usr/bin/env bash
# Order a hotel and an eSIM together. This creates a real order. Get approval first.
# It can take a couple of minutes. A call that timed out is safe to send again:
# https://docs.fortrip.ai/api#retries
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

tier=$(curl -fsS --max-time 60 "https://api.fortrip.ai/v1/me" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" | jq -er .tier)
[[ "$tier" == standard ]] || { echo "Use a standard credential for this example." >&2; exit 1; }

curl -sS --fail-with-body --max-time 180 -X POST "https://api.fortrip.ai/v1/orders" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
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
JSON
