{{#if claude-skill cli}}
## Ordering

{{#if cli}}
```bash
{{tool:orders create}} --offer <offerId> --guest 1:John:Smith --guest 2:Mary:Smith \
  --name "John Smith" --email john@example.com \
  --phone "+8613800000000"
```

{{/if}}
- Call `{{tool:orders create}}` only for the offer the user picked; never invent guests.
- `{{tool:orders create}}` can take about two minutes{{#if cli}}: allow the command at least 3 minutes{{/if}}. If it times out, {{#if cli}}run it again with identical flags{{/if}}{{#if claude-skill}}call it again with the same details{{/if}}: it returns the same order.
{{/if}}
