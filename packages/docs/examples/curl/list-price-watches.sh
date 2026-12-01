#!/usr/bin/env bash
# List the stays whose price Fortrip is watching, newest first.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
set -euo pipefail

curl -sS --fail-with-body --max-time 60 "https://api.fortrip.ai/v1/price-watches" \
  -H "Authorization: Bearer $FORTRIP_TOKEN"
