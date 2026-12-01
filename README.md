# Code by Prefill

**Give it a task. Get a pull request.**

An open-source cloud coding agent. It works on your GitHub repository in an
isolated sandbox and opens a pull request for you to review.

[code.prefill.here](https://code.prefill.here) · Invite-only while we test.
Join the waitlist on the site.

## Videos

| Launch film | Demo: one real task, start to merge |
| --- | --- |
| [![Launch film](apps/web/public/demo/launch.jpg)](https://code.prefill.here/demo/launch.mp4) | [![Demo](apps/web/public/demo/flow.jpg)](https://code.prefill.here/demo/flow.mp4) |

Click an image to play. Both use real footage of the app. Nothing is staged.

## How it works

1. **Describe the task.** Plain language, or start from a GitHub issue. Pick the
   repository, branch and model.
2. **Run many at once.** Each chat gets its own sandbox. Watch live, or wait for
   the notification.
3. **See the proof.** For web apps, the agent checks the change in a real
   browser and records a video and screenshots.
4. **Review and merge.** Every chat ends in a pull request with a summary and
   the proof linked. Merge it from the app.

## Pricing

1 credit = 1 cent. No subscription, no card.

- **Free:** 200 credits a month while we test, topped up on the 1st.
- **Machine time:** $0.30 an hour, billed by the minute.
- **Our models:** provider price + 20%. Or bring your own key.
- **Web use:** 0.12 credits per search or page read.

Buying credits is not open yet.

## Good to know

- Sign in with GitHub. GitHub repositories only.
- You choose which repositories the GitHub app can reach.
- Early version. Feedback decides what comes next.

## Run it locally

Needs Node.js 24+, [pnpm](https://pnpm.io) and Docker.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local
pnpm db:up
pnpm dev
```

Open http://localhost:3000.

Before a pull request, these must pass:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately via
[SECURITY.md](SECURITY.md).

## License

[AGPL-3.0](LICENSE)
