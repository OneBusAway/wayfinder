# Contributing to Wayfinder

Thanks for your interest in contributing! Wayfinder is an open source project and we genuinely appreciate help from the community. Here's how to make the process smooth for everyone.

## Getting Started

Head over to the [README](README.md) for setup. In short:

```bash
npm install
cp .env.example .env
# edit .env, then:
npm run validate-env
npm run dev
```

`npm run validate-env` checks your `.env` against `env-schema.json`. Fix anything it reports before debugging runtime errors.

If you still get stuck, open a discussion or ask in the [OneBusAway Slack workspace](https://opentransitsoftwarefoundation.org/join-our-slack).

## Finding Something to Work On

Browse the [issues list](https://github.com/OneBusAway/wayfinder/issues) and look for anything tagged **good first issue** if you're new to the project.

- **Ask, then wait to be assigned.** Comment on the issue to say you'd like to work on it, tag @tarunsinghofficial, and wait until you're assigned before you open a PR. **PRs for issues that aren't assigned to you are closed without review**, even if the fix is right. This includes issues you filed yourself.
- **One at a time.** Work on one issue at a time. Ask for the next one once your open PR has been merged or closed.

If you have an idea for something new, open an issue first to discuss it. This saves everyone time in case the feature doesn't align with the project's direction.

## Reporting a Bug

A good report shows what a real rider or a real deployment runs into. Please include:

- **What happens and where:** the page or feature, what you expected, and what you saw. Screenshots help.
- **How to reproduce it** in the app, or against a real OneBusAway server.

We close reports that describe something that can't happen in practice, for example a value a browser input can't produce, data a valid GTFS feed can't contain, configuration that `npm run validate-env` already rejects, or a problem that only shows up with made-up IDs or in a mocked test. If you later see it with real data, comment and we'll reopen it.

## Opening a PR

- **Link to the issue assigned to you** that your PR addresses (e.g., "Closes #123"). A PR without an assigned issue is closed without review.
- **Ask for a review.** When your PR is ready, request a review from a maintainer, or mention one in a comment if you can't add reviewers.
- **Fill in the PR template.** Explain the root cause in your own words, paste the test that fails on `develop` before your change, and describe what you checked in the running app. Keep the PR as Draft until every box in its checklist is true.
- **Keep PRs focused and small.** One feature or fix per PR. If you're touching multiple unrelated things, split them up.
- **Run checks before pushing:** `npm run lint` checks formatting and linting. `npm run format` will auto-fix formatting issues. `npm run prepush` also runs the full test suite — use it when you want a single pre-PR pass.
- **Write a clear description** of what you changed and why. Reviewers shouldn't have to reverse-engineer your intent from the diff.
- **Make sure tests pass.** Run `npx vitest run` or `npm run test:coverage` locally. If you're adding new functionality, add tests for it.

## Code Style

Prettier and ESLint are already configured — you don't need to make style decisions, just run the tools. The project uses tabs, single quotes, and a 100-character print width. For Svelte components, we use Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`) — follow the patterns you see in existing components rather than inventing new conventions.

## AI-Generated Code

Using AI tools is totally fine. But you own every line you submit — understand what it does, make sure it follows the patterns in the codebase, and test it properly. "The AI wrote it" isn't a valid response to a code review comment. Read it, verify it, make it yours.

## Communication

Be kind and respectful. Ask questions in issue comments or the [OneBusAway Slack](https://opentransitsoftwarefoundation.org/join-our-slack) — don't DM maintainers with general questions. If you're stuck on something, that's okay! Just ask. We'd rather help you get unstuck early than review a PR that went sideways.

## Review Timeline

Maintainers review PRs as time allows — this is volunteer-driven work. Please be patient. If you haven't heard anything after about a week, it's fine to leave a polite follow-up comment on the PR. We appreciate your patience and your contribution.
