{{#if cli}}
## Setup

Reuse Fortrip MCP tools when available. Prefer remote MCP with OAuth at `https://mcp.fortrip.ai/`, then a local MCP bridge for stdio-only clients. For a connection test only, get live offers for one hotel in Kyoto, Japan. When MCP is supported, stop setup here and skip the CLI instructions. Never switch accounts or bypass a workspace restriction.

### Shell only

Run every command as `npx -y fortrip@{{version}} <command>` (Node.js 22 or newer). The examples below shorten that to `fortrip`; `fortrip <command> --help` lists a command's flags.

Start with `{{tool:whoami}} --json`. For a connection test, run `{{tool:hotels search}} --place-name Kyoto --country JP --limit 3` and stop. If the service rejects an old CLI (exit 5), use the exact version it recommends for subsequent commands, including the bridge.

{{/if}}
{{#if claude-skill cli}}
## Sign-in

{{/if}}
Sign-in happens only in the browser. Never ask the user to paste a token.
{{#if claude-skill}}

If none of these tools are available, Fortrip isn't connected: tell the user to add the Fortrip connector or plugin and sign in.
{{/if}}
{{#if mcp claude-skill}}
If a tool says the user isn't signed in, have them sign in to Fortrip in their app, then make the call again.
{{/if}}
{{#if cli}}

If a command exits with code **3** and stderr has `loginUrl`, show it to the user as a link together with `userCode`, e.g. "Sign in to Fortrip: <loginUrl> (code <userCode>), then tell me when you're done." When they confirm, rerun the same command; it finishes the sign-in itself. Don't run `{{tool:login}}`: it waits for up to 10 minutes. Commands that exit 3 together share one `loginUrl`; show it once. If the rerun gives a different `loginUrl`, show that one.

In a remote agent environment or a CI run without a browser, the user can set `FORTRIP_TOKEN` instead. If stderr names `tokenSource` without a link, have them fix that credential locally.

Output on stdout or stderr can carry `warning` (with `recoveryFile` when a sign-in couldn't be saved): pass it on to the user.
{{/if}}
