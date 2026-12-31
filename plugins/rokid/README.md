# Fortrip for Rokid glasses

An [AIUI](https://aiui.rokid.com/) app that searches hotels, shows live offers,
places orders and answers about them by voice, on Rokid glasses. The words on
screen are in Chinese.

It is a client of the hosted MCP server, `https://mcp.fortrip.ai/`. Rokid's own
model picks the tools, and the app reads the list of tools each time it opens,
so most new tools work without a new build. The app itself does what a chat
client would:

- **Sign-in** with a code: the user approves it at `fortrip.ai/device` on a
  phone or computer (OAuth device authorization).
- **Lists to pick from**: hotels, then rooms, then the offer.
- **A key press before anything changes**: an order or a cancellation shows
  what Fortrip says it is, and is sent only once the user confirms it.
- **No payment on the glasses**: the user pays from the emailed payment link.

## Layout

| Path | What it is |
|---|---|
| `app.json`, `app.js`, `pages/` | The app and its one page |
| `AGENTS.md` | What Rokid's assistant is told the app is for. It ships with the app |
| `lib/agent.js` | The conversation: the model, its tool calls and the checks on them |
| `lib/flow.js` | The screens |
| `lib/heard.js`, `lib/text.js` | Reading what the user said, and what the server answered |
| `lib/mcp.js`, `lib/api.js`, `lib/device.js` | The MCP client, sign-in and the HTTP API, and the glasses' microphone, voice and model |
| `lib/contract.js` | Generated from `@fortrip/agent-contract` by `npm run contract` |

`lib/config.js` holds the app's OAuth client ID. It belongs to a public client
and is not a secret: the app runs on the user's glasses, where there is no
environment to read it from.

## Development

Node.js 22 or newer. The folder is not part of the pnpm workspace, and has its
own `package.json`.

```bash
npm ci
npm test         # the whole flow, against a fake server and model
npm run preview  # the app in a browser, on made-up answers
npm run pack     # dist/fortrip-rokid.aix
```

To run it against the real service, import a folder with only `AGENTS.md`,
`app.json`, `app.js`, `lib` and `pages` into AIUI Studio. Confirming an order
there makes a real one.
