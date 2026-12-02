{{#if cli}}
## Setup

Run every command as `npx -y fortrip@latest <command>` (Node.js 22 or newer). The examples below shorten that to `fortrip`; `fortrip <command> --help` lists a command's flags.

Running `{{tool:whoami}}` when the user first asks about hotels lets the sign-in happen while they answer your follow-up questions.

{{/if}}
{{#if claude-skill cli}}
## Sign-in

{{/if}}
Sign-in happens only in the browser. Never ask the user to paste a token.
{{#if claude-skill}}

If none of these tools are available, Fortrip isn't connected: tell the user to add the Fortrip connector or plugin and sign in.
{{/if}}
{{#if mcp claude-skill}}
If a tool says the user isn't signed in, ask them to reconnect.
{{/if}}
{{#if cli}}

If a command exits with code **3** and stderr has `loginUrl`, show it to the user as a link together with `userCode`, e.g. "Sign in to Fortrip: <loginUrl> (code <userCode>), then tell me when you're done." When they confirm, rerun the same command; it finishes the sign-in itself. Don't run `{{tool:login}}`: it waits for up to 10 minutes. Commands that exit 3 together share one `loginUrl`; show it once. If the rerun gives a different `loginUrl`, show that one.

In a remote agent environment or a CI run without a browser, the user can set `FORTRIP_TOKEN` instead.

Output on stdout or stderr can carry `warning` (with `recoveryFile` when a sign-in couldn't be saved): pass it on to the user.
{{/if}}
