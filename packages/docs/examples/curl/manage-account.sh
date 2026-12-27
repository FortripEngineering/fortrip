#!/usr/bin/env bash
# Redeem a code the user gave, and read their coupons, points and invite link.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/account" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "redeem": "SPRING15"
}
JSON
