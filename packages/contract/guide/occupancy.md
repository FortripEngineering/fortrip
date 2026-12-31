{{#if claude-skill cli}}
## Rooms and guests

- {{#if mcp claude-skill}}Use `stay.rooms` for search and `rooms` for offers. List each room's party as `{ adults, childrenAges }`. For two rooms, each of 2 adults and a child of 6, send `[{ adults: 2, childrenAges: [6] }, { adults: 2, childrenAges: [6] }]`{{/if}}{{#if cli}}`--room <adults[:age,…]>`, once per room, gives each room's party: two rooms, each of 2 adults and a child of 6, is `--room 2:6 --room 2:6`{{/if}}.
- Ask each child's age; offers need it.
- If the party doesn't split evenly across the rooms (3 adults in 2 rooms), ask the user how it splits.
- Offers take one party per call, every room the same: for different parties, get offers once per party, then order them together.
{{/if}}
