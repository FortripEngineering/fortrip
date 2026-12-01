#!/usr/bin/env bash
# Stop a price watch: no more drop emails.
# Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
set -euo pipefail

curl -sS --fail-with-body --max-time 60 -X DELETE "https://api.fortrip.ai/v1/price-watches/pw_Tn6rB2xW9kQ4mL7cV3Zs" \
  -H "Authorization: Bearer $FORTRIP_TOKEN"
