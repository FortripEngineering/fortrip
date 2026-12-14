#!/usr/bin/env bash
# Search eSIMs that cover Japan for at least seven days.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/esims/search" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "countries": [
    "JP"
  ],
  "days": 7
}
JSON
