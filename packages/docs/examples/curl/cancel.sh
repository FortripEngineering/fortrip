#!/usr/bin/env bash
# Cancel only the eSIM in a paid order, accepting no penalty.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/orders/ord_Wr4tY7uI0oPa3SdF6gHj/cancel" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "items": [
    "itm_JapanEsim03GB0000000"
  ],
  "expectedStatus": "confirmed",
  "maximumPenalty": {
    "amount": "0.00",
    "currency": "USD"
  }
}
JSON
