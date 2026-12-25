<!-- wayfinder-pr-template:v1 -->
<!-- ^ Keep the marker line above this comment.

     Draft pull requests may leave boxes unchecked. Before marking a pull request
     ready for review, check every box under Checklist.

     An explanation does not replace a required check. If a statement is not true
     yet, keep the pull request as Draft.

     Everything else, including these guidance comments, is yours to delete. -->

Closes #

<!-- An issue a maintainer has assigned to you (see CONTRIBUTING.md). PRs without one are closed without review. Use "Part of #N" if this doesn't fully close it. -->

## What it does

<!-- 1–3 sentences: the problem a rider or deployment had, and the fix. -->

## Root cause

<!-- In your own words. For a bug fix: why it happened, with file:line. For a feature: the gap it fills. -->

## Testing

<!-- What you actually ran. Paste real output, not descriptions. CI already runs lint, tests and the build. -->

- **Test failing on `develop` before this change:** <!-- The failing assertion. Write "n/a" if this isn't a bug fix. -->
- **Manual check in the app:** <!-- What you did in the running app, against which OneBusAway server or region, and what you saw. -->
- **Screenshots (UI changes only):** <!-- Before and after. Include narrow and dark mode if the change affects them. -->

## Checklist

**Ready-for-review requirement:** Every box must be checked. If any statement is not true, keep the pull request
as Draft.

- [ ] The issue above is assigned to me, and was before I opened this PR.
- [ ] This PR addresses one issue.
- [ ] It is under ~200 changed lines, or the description says why it can't be split.
- [ ] This PR is not a bug fix, or the new or changed test fails on `develop` and passes on this branch.
- [ ] `npm run lint` and `npx vitest run` pass locally.
- [ ] New files are TypeScript (`.ts`, `.svelte.ts`, or a component with `<script lang="ts">`).
- [ ] This PR changes no UI, or it uses components from `src/components/ui/` (Shadcn-Svelte) before hand-written Tailwind, with theme tokens from `src/app.css`.
- [ ] This PR adds no user-facing text, or each new string is in `src/locales/en.json` and shown with `$t(...)`.
- [ ] This PR changes no UI, or the description has before and after screenshots.
- [ ] I read every line of this diff and can explain it if asked.

## Notes for reviewers (optional)

<!-- The riskiest part of this change, follow-ups, scope limits. -->
