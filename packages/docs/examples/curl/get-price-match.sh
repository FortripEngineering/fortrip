#!/usr/bin/env bash
# Read a price match: its status, and the coupon for this booking if it matched.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

curl -sS --fail-with-body --max-time 60 "https://api.fortrip.ai/v1/price-matches/clm_Hk5vN8cR2xTq6Wm9Lp3Z" \
  -H "Authorization: Bearer $FORTRIP_TOKEN"
