{{#if claude-skill cli}}
## Before giving the payment link

1. Show the user the order's total and currency (with the coupon and the points, when used, and what each took off, and why a code they gave wasn't applied), each item (for a hotel: hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term: meals, cancellation (status, deadline, penalties) and fees payable at the property, unknowns included, so they can catch a wrong name, contact or request before paying; to correct one, order again (see below).
2. End that reply by asking the user to confirm, and wait for a clear yes. Urgency is not consent.
3. Then {{#if token-pay}}pay one way only: {{/if}}give the payment link exactly as shown (it is not in quotes; don't shorten, rebuild or re-encode it){{#if token-pay}}, or pay without the link as below{{/if}}.
{{#if cli}}
4. After the user pays, check the order with `{{tool:orders get}}`.
{{/if}}

- The payment link works like a payment credential: anyone holding it can pay. Give it to this user only, never in shared channels, documents, logs or tickets.
- To change an unpaid order (a corrected guest name or contact, an item added or removed), call `{{tool:orders create}}` again with its offers: the new order replaces it, and only the new link can be paid. An offer in a paid order is not ordered again: get offers again.
- An order awaiting payment whose Payment link line says there is none has a payment being processed: don't give an earlier link.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link{{#if token-pay}} or, by token, through `{{tool:orders pay}}`{{/if}}.

{{#if token-pay}}
## Paying without the link

{{#if cli}}Only for an order whose text has a "Pay without the link" line; that text ends with the steps. {{/if}}`{{tool:orders pay}}` answers once the hotel has answered: usually with the order confirmed; otherwise still confirming, or failed if the hotel refused, its payment released. Tell the user the status it answers. It can take about two minutes{{#if cli}}: allow the command at least 3 minutes{{/if}}. If it times out, read the order first. Retry once with the same token only if still awaiting payment with no payment in progress. Never send a new token or a link while the outcome is unknown. A token pays one order only.

{{/if}}
{{/if}}
