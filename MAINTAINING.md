# Maintaining this repository

How the packages, the listings and the docs in this repository are generated,
published and released.

## Layout

| Path | What it is | How it's published |
|---|---|---|
| [`packages/contract`](packages/contract) | The contract of Fortrip API v1: limits, paths, request and response schemas, error codes, field rules, the specs of the MCP tools and CLI commands, and the agent guide, written once and rendered for the MCP server, the Claude skill and the CLI | npm: `@fortrip/agent-contract`, from a `v*` tag on `main`, together with `fortrip` |
| [`packages/cli`](packages/cli) | The `fortrip` CLI: hotel search, live offers, orders and payment links from a shell, the local MCP bridge (`fortrip mcp`) | npm: `fortrip`, from a `v*` tag on `main`, together with `@fortrip/agent-contract` |
| [`plugins/claude`](plugins/claude) | Claude plugin (hosted MCP server + static skill, generated) | Submitted in the [developer portal](https://claude.ai/directory/manage); `.claude-plugin/marketplace.json` at the root lets Claude Code add this repo as a marketplace |
| [`plugins/openai`](plugins/openai) | ChatGPT / Codex plugin | Zip uploaded in the OpenAI portal |
| [`plugins/workbuddy`](plugins/workbuddy) | [WorkBuddy](https://open.workbuddy.cn) connector (hosted MCP server + skill, generated) | Zip uploaded in the WorkBuddy open platform |
| [`plugins/rokid`](plugins/rokid) | App for Rokid glasses (AIUI), a client of the hosted MCP server | Imported into [AIUI Studio](https://aiui.rokid.com/) and submitted there for review |
| [`plugins/registry`](plugins/registry) | [MCP Registry](https://registry.modelcontextprotocol.io) entry | The **Publish Fortrip to MCP Registry** workflow |
| [`skills/fortrip-cli`](skills/fortrip-cli) | Skill for agents with a shell (generated) | `npx skills add` reads it from the `stable` branch (below) |
| `scripts` | Repo-wide scripts: `generate.ts` renders the skills, `validate.mjs` checks the listings | |

## Generated files

All four skills and the contract's `src/guide-data.generated.ts` are
generated. The shared instructions live in `packages/contract/guide/*.md`.
Edit `scripts/generate.ts` for front matter and the extra decisions embedded
in the short OpenAI and WorkBuddy skills. Claude and the CLI also include
`references/planning.md`. Run `pnpm generate`, check the result with
`pnpm generate --check` and commit the generated files with their sources.

## Publishing

### Claude plugin

`plugins/claude` is a plugin with two parts:

- `.mcp.json` points at the hosted MCP server. On claude.ai and in Cowork it
  shows up on the plugin's Connectors tab, where users sign in with their
  Fortrip account (OAuth); Claude Code connects to it directly.
- `skills/fortrip/` is the generated skill that tells Claude how to use the
  tools: call order, occupancy per room, prices and currency, confirming
  before the payment link, and errors. `references/planning.md` covers
  flexible dates, budgets, split stays and several destinations.

The skill is self-contained: the directory doesn't allow a plugin to fetch
instructions at runtime (Software Directory Policy §2F), and its validator
blocks unpinned `npx` launchers, so the CLI skill stays outside
`plugins/claude`. `pnpm validate` fails if a file under it mentions `npx`,
`fortrip@latest` or `get_planning_guide`.

Claude Code users add the marketplace at the `stable` branch
(`claude plugin marketplace add FortripEngineering/fortrip#stable`, below), so
a plugin change reaches them with the next docs deploy, not when it merges.

Submit the `plugins/claude` folder in the
[developer portal](https://claude.ai/directory/manage). Check it with:

```bash
claude plugin validate --strict plugins/claude
claude plugin validate --strict .
```

The second command checks `.claude-plugin/marketplace.json` at the repository
root. It lists `plugins/claude` as a plugin, which lets `npx skills add` find
the plugin's skill next to `skills/fortrip-cli`, and lets Claude Code add this
repository as a marketplace.

Claude Code keeps users on the `version` in `plugin.json`, so bump it whenever
anything in `plugins/claude` changes, regenerated skill text included: patch
for wording, minor for new behaviour or components, major for changes that
break how people use it. `pnpm validate` fails when anything under
`plugins/claude` changes without a version increase over the target branch.
The directory takes the listing icon from the first submission only.

### CLI skill

`skills/fortrip-cli` is the CLI's guide as a static skill: the agent reads the
commands, call order, sign-in and what to show the user before a payment link
from the skill itself. It needs Node.js 22 or newer and isn't part of the
Claude directory plugin.

```bash
npx skills add https://github.com/FortripEngineering/fortrip/tree/stable/skills/fortrip-cli
```

### Changing the live CLI major

Before the service switches, publish the matching CLI and prepare its exact
install command, local MCP configuration and generated skill together. When
the service uses an rc and npm still defaults to an older major, prepare a
docs-only fix from `stable` targeting that rc. Keep the released contract
source unchanged. Use the version the service pins, since a newer rc of the
same major can have incompatible order data.

Check `npm view fortrip dist-tags` and the published version. Probe
`GET /v1/me` without credentials using `User-Agent: fortrip-cli/<version>`.
A 426 blocks rollout. A 401 only verifies the version check. Replay search
and order fixtures against the matching CLI and check the rendered result.
Verify a read-only search after sign-in. Update the docs and `stable`
together, and tell users of older installs to refresh the skill and local
bridge. Record plugin versions and the submitted skill file hashes so the
installed versions can be compared after review.

### The `stable` branch

The skills and the Claude marketplace install from `stable`, never `main`:
`main` runs ahead of npm and of the live server, and a skill read from it
can describe a contract the server doesn't serve yet. `stable` is the commit
the live docs were deployed from: a maintainer moves it there after each docs
deploy (see Docs below), and nothing else moves it. A workflow can't: its
token may not move a branch over commits that change `.github/workflows`.

### OpenAI plugin

`plugins/openai/plugin.json` holds the listing copy and review test cases,
`mcp.json` the hosted server URL and how a client signs in to it (OAuth, the
client registered by its metadata document), and `skills/fortrip` the
generated skill. `mcp.json` follows the Agent Plugins schema
(`type: streamable-http`) but for the server's `extensions`, where OpenAI's
packaging guide puts the sign-in declaration, while `plugins/claude/.mcp.json` follows Claude's
(`type: http`); both point at the same server. Build the upload:

```bash
cd plugins/openai && rm -f ../../fortrip-openai.zip && zip -rX ../../fortrip-openai.zip plugin.json mcp.json assets skills
```

Upload the zip in the OpenAI portal. The portal verifies the domain through
`https://mcp.fortrip.ai/.well-known/openai-apps-challenge`, served by mcp.fortrip.ai.

### WorkBuddy connector

`plugins/workbuddy` is a connector for the [WorkBuddy open platform](https://open.workbuddy.cn/docs/connector),
in its "MCP + Skill" form: `connector-meta.json` holds the listing copy in
Chinese and English and how a user signs in (WorkBuddy's cloud registers
itself with our authorization server and holds the tokens), `mcp.json` the
hosted server, `icon.png` the icon and `skills/fortrip` the generated skill.
The package holds no client ID or secret. Build the upload:

```bash
git archive --format=zip --prefix=fortrip/ -o fortrip-workbuddy.zip HEAD:plugins/workbuddy
```

Raise `version` in `connector-meta.json` with every upload.

### Rokid glasses app

`plugins/rokid` is an app of its own, outside the pnpm workspace. It reads hotel
names, rooms and prices out of the text the MCP server renders, and takes no
order for an offer it can't read. So CI's `rokid` job runs its tests twice: on
the contract it pins, and on the one in this repository. When only the second
fails, the app needs a change, and a new review by Rokid, before the service
moves to that contract. Its [README](plugins/rokid/README.md) says how to build
it.

### MCP Registry

`pnpm validate` compares the Registry entry and Claude plugin with
`origin/main` for releases and `origin/stable` for PRs targeting `stable`.
Locally, check out a branch tracking `origin/stable` or run
`GITHUB_BASE_REF=stable pnpm validate` after `git fetch origin` for a docs
fix. An unchanged listing keeps its version. Changes still require a bump.

`plugins/registry/server.json` lists Fortrip as
`io.github.FortripEngineering/fortrip`, with two ways to connect: the hosted
server (`remotes`) and the npm package `fortrip`, run as `fortrip mcp`
(`packages`; the `mcpName` in `packages/cli/package.json` must equal the
entry's name). The entry is published by its own workflow, **Publish Fortrip to
MCP Registry** (`.github/workflows/publish-mcp-registry.yml`), which runs from
`main` or a stable release's tag, refuses a release candidate, and waits for a
human to approve the `mcp-registry` environment (set up once by the owner to
allow the tag pattern `v*` besides `main`). A stable release publishes it on
its own (Releasing, below). To publish
another change, bump `version` (a version can't go down), merge to `main` and
run the workflow; not while `main` lists a release candidate, which it
refuses.

To deprecate an old version, or make it active again, run **Set an MCP
Registry version's status** (`.github/workflows/mcp-registry-status.yml`)
with the version, the status and, when deprecating, a message (the publisher
takes none for `active`). It runs only from `main`, and waits for the same
approval. A personal `mcp-publisher login github` can't do this:
it only gets `io.github.<user>/*`, so the org namespace comes through this
repository's OIDC identity.

The Registry binds the server URL to one name, so a rename means deleting the
old entry before publishing the new one.

## Releasing

`fortrip` and `@fortrip/agent-contract` are released together, at the same
version.

A release that changes a data shape (an input, an output, an error or a
route), or whose words describe behaviour the service doesn't have in
production yet, goes out as a release candidate first (`X.Y.Z-rc.N`): the
service runs it in production before `npm install` picks it up, and the stable
follows once that has been checked. A release that changes only words is
released as a stable directly.

1. In a PR, run `pnpm release X.Y.Z` (or `X.Y.Z-rc.N`) after `git fetch`. It
   sets `version` in both `package.json` files and the CLI version that
   `plugins/registry/server.json` lists, raises the entry's own `version` once
   over `main`'s, dates the changelog entry of a stable version, and runs
   `pnpm generate`. Commit what it changes and merge the PR into `main` once CI
   passes.
2. Tag the merge commit on `main` and push the tag:

   ```bash
   git checkout main && git pull
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```

3. A human approves the `npm-publish` environment. The workflow
   [`publish.yml`](.github/workflows/publish.yml) then publishes both packages
   to npm through trusted publishing (npm's OIDC sign-in from GitHub Actions,
   so no npm token is stored in GitHub), which gives them provenance.
4. For a stable version, the workflow then lists it in the MCP Registry:
   its `registry` job runs **Publish Fortrip to MCP Registry**, which waits for
   npm to serve the version and for a human to approve the `mcp-registry`
   environment. A release candidate isn't listed.

The workflow refuses a tag that isn't `vX.Y.Z` or `vX.Y.Z-rc.N`, that differs
from the `version` in either `package.json`, or that isn't on `main`. Its
`build` job runs typecheck, tests and the build and packs both tarballs; its
`publish` job, in the `npm-publish` environment, publishes those tarballs
(`@fortrip/agent-contract` first) without installing or building anything. A
release candidate, tagged `vX.Y.Z-rc.N`, is published under the `next`
dist-tag, so `npm install` doesn't pick it up. Rerunning the publish job after
a partial publish skips what is already on npm.

## Docs

[`packages/docs`](packages/docs) is the Fumadocs site behind `docs.fortrip.ai`.

```bash
pnpm --filter ./packages/docs dev   # local dev server
pnpm --filter ./packages/docs test  # its tests
```

The header has two tabs, Guide and API reference, and the sidebar lists the
pages of the one being read. Each tab is a `meta.json` (and its
`meta.zh.json`) in `content/docs/(guide)` and `content/docs/(api)`. The pages
stay in `content/docs`: list a new one in one of the two tabs.

The site is in English, at `/`, and Chinese, at `/zh`
([`lib/i18n.ts`](packages/docs/lib/i18n.ts)). A page's Chinese translation
is the file next to it with `.zh` before the extension (`payments.zh.mdx`,
`meta.zh.json`); write its links to other pages as in English (`/payments`),
and they lead to the Chinese pages. A page with no translation is served in
English under `/zh`, with a note saying so, and the English page is its
canonical. When you change an English page that has a translation, change the
translation too. The pages and tables built from the contract take their
Chinese from [`lib/reference/zh.json`](packages/docs/lib/reference/zh.json),
by the English sentence: add the new sentence there when the contract or the
docs' data changes one, or the docs tests fail on the page left in English.
The site's own words (menus, footer) are in `UI` in
`lib/i18n.ts`.

Production docs follow the live server, not `main`. A docs deploy is a
`docs-*` tag, and the order is:

1. Tag `vX.Y.Z` (npm, see Releasing above).
2. Ship the server release that runs that contract to production: the
   version itself or its last release candidate.
3. Push the tag `docs-X.Y.Z`.
4. A human approves the `docs-production` environment. The workflow
   [`deploy-docs.yml`](.github/workflows/deploy-docs.yml) then builds and
   deploys to Vercel.

The workflow refuses to deploy unless all of these hold at the tagged commit:

- the contract's version is `X.Y.Z` or `X.Y.Z-rc.N`;
- `packages/contract/src` is unchanged since the tag of that version
  (`vX.Y.Z` or `vX.Y.Z-rc.N`);
- the changelog has the version's entry, dated, and no entry says "Not
  released yet.". The entry of an rc's own `X.Y.Z` is the exception: it isn't
  dated, and says so.

An rc's docs go out only when the owner decides to publish them before the
release. Until `X.Y.Z` is released, every page and `llms.txt` say that it is
live as a release candidate: change that line (`unreleased` in
`packages/docs/lib/i18n.ts`) if the service doesn't run it yet.

The tag name itself is free-form. So once `main` has moved on from the live
release (contract changes, or a new undated changelog entry), a docs deploy
can't go out from `main`: cut a short branch from `stable` (the live docs'
commit, so earlier docs fixes stay), make the docs-only fix there, tag
`docs-X.Y.Z-<n>` on that branch and push the tag, and also merge the fix to
`main`. A docs-only fix needs no npm release and no changelog entry.

`pnpm release X.Y.Z` dates the version's changelog entry; without the date the
changelog gate fails.

Once the deploy is live, move `stable` to the deployed commit, with the tag
just deployed (`docs-X.Y.Z-<n>` for a docs-only fix):

```bash
git fetch --tags && git push --force origin 'refs/tags/docs-X.Y.Z^{commit}:refs/heads/stable'
```

It is forced because a docs-only fix sits on its own branch, not ahead of
`stable`.

One-time setup, by the owner:

- A Vercel project with Root Directory `packages/docs`, framework Next.js,
  "Include files outside the root directory" left on (the build reads
  `packages/contract` and `packages/cli/package.json`) and preview
  deployments on. [`packages/docs/vercel.json`](packages/docs/vercel.json)
  turns off Git deployments of `main`: production would otherwise follow
  `main` and skip the approval. Other branches still get previews. On the
  first real run, confirm a push to `main` creates no production deployment.
  Importing the project deploys `main` once anyway; the first `docs-*` deploy
  replaces it.
- The `docs.fortrip.ai` domain on that project, and Vercel Analytics enabled.
- The GitHub environment `docs-production`, with the same required reviewers
  as `npm-publish` ("Prevent self-review" off, as there, so whoever pushes the
  tag can approve), deployment branches and tags limited to the tag pattern
  `docs-*`, and the secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and
  `VERCEL_PROJECT_ID`.
- On the first deploy, confirm `vercel build` succeeds without
  `VERCEL_TOKEN`: the workflow gives the token only to `vercel pull` and
  `vercel deploy`, since the build runs the dependencies' code.
