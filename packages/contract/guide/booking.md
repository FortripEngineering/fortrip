{{#if claude-skill cli}}
## Ordering

{{#if cli}}
```bash
{{tool:orders create}} --offer <offerId> --guest 1:John:Smith --guest 2:Mary:Smith \
  --name "John Smith" --email john@example.com \
  --phone "+8613800000000"
```

{{/if}}
- Call `{{tool:orders create}}` only for the offer the user picked; never invent guests.{{#if cli}} A guest is `--guest 1:John:Smith`: room 1, first name, last name.{{/if}}
{{#if cli}}
- `{{tool:orders create}}` can take about two minutes: allow the command at least 3 minutes. If it times out, run it again with identical flags: it returns the same order.
{{/if}}
{{/if}}
