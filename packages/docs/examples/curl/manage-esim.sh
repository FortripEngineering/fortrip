#!/usr/bin/env bash
# Stop the data of an eSIM that is on a phone.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token.
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X POST "https://api.fortrip.ai/v1/esims/itm_JapanEsim10000000000/manage" \
  -H "Authorization: Bearer $FORTRIP_TOKEN" \
  -H "Content-Type: application/json" \
  --data @- <<'JSON'
{
  "action": "pause"
}
JSON
