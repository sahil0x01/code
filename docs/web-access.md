# Web access

The agent has two tools, `web_search` and `fetch_url`, served by [Parallel](https://parallel.ai) for
every model, including users' own.

**Tried against the real service on 2026-11-30:** search (about 0.9 s), search limited to given domains, a
page read (about 0.4 s) and a missing page (reported as HTTP 404, with no billed units). A full run with
DeepSeek Flash on Venice searched, read a page, wrote the answer to a file and was charged correctly. It used
a local git repository and a Docker sandbox, not GitHub or Agent37. An `/ask` run through the local web app
and worker also passed, with a GitHub repository and a restricted Docker sandbox.

## Set up

1. Create an API key at parallel.ai.
2. Set `PARALLEL_API_KEY` in the worker's environment and restart it. Without it, runs have no web tools.

Each project can turn web access off under Setup commands. It is on by default.

## Price

| Call | Parallel's price | In credits (with the 20% markup) |
|---|---|---|
| Search (`fast` mode, up to 10 results) | $1 per 1,000 | 0.12 |
| Page read | $1 per 1,000 | 0.12 |

Users pay for both, also on their own model. There is no limit on the number of calls: a run is limited
by the user's credits and by the spending cap for one run (`RUN_MAX_COST_USD`). The price is taken
before a call and given back if the call fails. Parallel does not say whether it bills failed calls; the one
missing page tried reported none.

## How it works

- Calls are made by the worker, so the sandbox's network limits are unchanged.
- Read-only turns (plan, ask, review) have the tools too. Helpers started with `task` do not.
- A result begins with its links, which the chat page shows under the step.

To run the live test (costs a fraction of a cent), from `packages/agent`:

```bash
node --env-file=../../apps/worker/.env node_modules/vitest/vitest.mjs run src/web.live.test.ts
```

The same command in `packages/runner` runs a real model with the tools (needs `VENICE_API_KEY` and Docker;
costs a few cents).

## Safety, and what it does not stop

- Project variables, the user's model key and the GitHub token are cut out of queries and addresses.
  An address holding a percent-encoded secret is refused. **Other encodings, or a secret split across
  calls, would get through.** A page that tricks the agent could use this to send data out, past the
  sandbox's network rules. Turn web access off for a project where that matters.
- Page text is marked as untrusted. This lowers the risk of the agent following it; it does not remove it.
- Parallel's terms let it train on queries, and its output for one user may not be cached for others.
