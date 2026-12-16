{{#if claude-skill cli}}
## Ordering

{{#if cli}}
If all you have is an offer ID, recover its details from the conversation or fetch fresh offers. Confirm any new selection. Before creating any order, run `{{tool:whoami}} --json` with the same credential used for offers and the order. Read `tier`. Stop if unknown.

- `standard` (including browser sign-in) creates a real unpaid order. Follow the payment steps below.
- `merchant` via `FORTRIP_TOKEN` reserves credit and submits a real reservation immediately. Show the stay, guests, contact, total, currency, terms and credit impact. Get explicit approval **before** creating the order. No payment link or token applies. Check status after submission.

```bash
{{tool:orders create}} --offer <offerId> --guest 1:John:Smith \
  --name "John Smith" --email john@example.com \
  --phone "+8613800000000"
```

{{/if}}
- Call `{{tool:orders create}}` once, with every offer the user picked; never invent guests.{{#if cli}} Each `--offer` starts an item; `--guest`, `--special-requests` and `--quantity` after it are that item's. A guest is `--guest 1:John:Smith`: room 1, first name, last name.{{/if}}
{{#if cli}}
- `{{tool:orders create}}` can take about two minutes: allow the command at least 3 minutes. If it times out, run it again with identical flags: it returns the same order.
{{/if}}
{{/if}}
