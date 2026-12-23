#!/usr/bin/env bash
# Watch the price of an offer: the user is emailed once if it drops.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/price-watches" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "offerId": "off_Bz6yN1cD5fGh8JkM2pQs"
}
JSON
