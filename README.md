<p align="center">
  <a href="https://fortrip.ai/agents">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/fortrip-logo-white.svg">
      <img src="packages/docs/public/fortrip-logo.svg" alt="Fortrip" width="280">
    </picture>
  </a>
</p>

<h3 align="center">Hotel booking for AI agents</h3>

<p align="center">
  Search hotels, compare live rates, book and cancel,<br>
  from Claude, ChatGPT, Codex, Cursor or your own agent.
</p>

<p align="center">
  <a href="https://docs.fortrip.ai"><strong>Docs</strong></a> ·
  <a href="https://docs.fortrip.ai/quickstart">Quickstart</a> ·
  <a href="https://docs.fortrip.ai/api">HTTP API</a> ·
  <a href="https://docs.fortrip.ai/mcp">MCP server</a> ·
  <a href="https://docs.fortrip.ai/cli">CLI</a> ·
  <a href="https://docs.fortrip.ai/changelog">Changelog</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/fortrip"><img src="https://img.shields.io/npm/v/fortrip?label=fortrip" alt="fortrip on npm"></a>
  <a href="https://github.com/FortripEngineering/fortrip/actions/workflows/ci.yml"><img src="https://github.com/FortripEngineering/fortrip/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache License 2.0"></a>
  <img src="https://img.shields.io/node/v/fortrip" alt="Node.js 22 or newer">
</p>

## What an agent can do

- **Search** hotels in a city, region or country, near a place, or by name or brand.
- **Price** a stay with live offers: the room, the meals, the total, fees paid at the hotel and the cancellation terms.
- **Book** an offer. The user reviews the terms and pays on Fortrip's payment page: the agent never sees a card.
- **Follow** the order until the hotel confirms, cancel it under its terms, and list past orders.

When `search_esims` is available, agents can also compare travel eSIM plans.

See the [live docs](https://docs.fortrip.ai) for the deployed version. Available tools depend on the connection and account.

## Get started

Reuse an existing Fortrip connection. Prefer remote MCP even when the agent can run commands.

| You use | Set it up |
|---|---|
| **ChatGPT or Claude** | Add [Fortrip in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6afb18bddaf081919144985d701f7c6d) or [Fortrip in Claude](https://claude.ai/directory/fortrip) and sign in. |
| **Codex, Claude Code, Cursor or another MCP client** | Add `https://mcp.fortrip.ai/` with OAuth. See [client setup](https://docs.fortrip.ai/install#clients). |
| **Local MCP only** | Follow the [stdio bridge instructions](https://docs.fortrip.ai/install#local-mcp). |
| **Shell agent without MCP** | `npx skills add https://github.com/FortripEngineering/fortrip/tree/stable/skills/fortrip-cli` |
| **A terminal** | [Install the matching CLI](https://docs.fortrip.ai/cli#install), then run `fortrip whoami --json` and `fortrip hotels search --place-name Kyoto --country JP --limit 3`. |
| **Your own code** | [Check a credential, search and get an offer](https://docs.fortrip.ai/api-quickstart). Stop there. With a merchant account's API key, creating an order reserves credit and books. |

> Use Fortrip to find three hotels in Kyoto, Japan. Show only their names and areas. Skip prices and stop before booking.

## How a booking works

[Orders and payment](https://docs.fortrip.ai/payments) has the whole flow, with cancelling.

## In this repository

| Path | What it is |
|---|---|
| [`packages/cli`](packages/cli) | The `fortrip` command-line tool, and the local MCP bridge, `fortrip mcp`. On npm as [`fortrip`](https://www.npmjs.com/package/fortrip). |
| [`packages/contract`](packages/contract) | The contract every surface shares: schemas, limits, error codes, the specs of the MCP tools and CLI commands, and the agent guide. On npm as [`@fortrip/agent-contract`](https://www.npmjs.com/package/@fortrip/agent-contract). |
| [`packages/docs`](packages/docs) | The site at [docs.fortrip.ai](https://docs.fortrip.ai). |
| [`plugins`](plugins) | The listings for Claude, ChatGPT and Codex, WorkBuddy and the MCP Registry, and the app for Rokid glasses. |
| [`skills/fortrip-cli`](skills/fortrip-cli) | The skill for agents with a shell. |

## Development

Node.js 22 or newer and [pnpm](https://pnpm.io) 11.

```bash
pnpm install
pnpm test             # tests of every package, and of the scripts
pnpm generate         # renders the skills from the contract
pnpm generate --check # fails with a diff when a generated file is stale
pnpm build && pnpm validate   # checks the store listings
```

`pnpm typecheck` and `pnpm build` run for every package too. CI runs
typecheck, tests and the build on Node.js 22 and 24, and on 24 also
`pnpm generate --check`, `pnpm validate` and `claude plugin validate --strict`
on `.`, `plugins/claude` and `skills`.

Publishing the listings, releasing to npm and deploying the docs are in
[MAINTAINING.md](MAINTAINING.md).

## Support

For help with a booking, email [support@fortrip.ai](mailto:support@fortrip.ai)
with the order's reference. Never send the payment link. The
[FAQ](https://docs.fortrip.ai/faq) answers common questions.

## License

[Apache License 2.0](LICENSE). Copyright 2026 FortripAI, Inc. (see
[NOTICE](NOTICE)). Releases before 2.0.0 were published under the MIT License.
This license does not grant access to the hosted Fortrip service, hotel
inventory, or third-party data.

## Trademarks

"Fortrip" and the Fortrip logo are trademarks of FortripAI, Inc. The Apache
License 2.0 does not grant permission to use the trade names, trademarks,
service marks or product names of FortripAI, Inc., except as required for
reasonable and customary use in describing the origin of the software and
reproducing the content of the NOTICE file (section 6).
