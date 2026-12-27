#!/usr/bin/env bash
# Ask for a price match: the user saw this offer for less on TravelDeals.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/price-matches" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "offerId": "off_Bz6yN1cD5fGh8JkM2pQs",
  "site": "TravelDeals",
  "seenTotal": {
    "amount": "79.00",
    "currency": "USD"
  }
}
JSON
