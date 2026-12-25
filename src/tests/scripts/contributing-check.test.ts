import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	REPORT_MARKER,
	TEMPLATE_MARKER,
	checkAssignment,
	checkOpenPrs,
	checkTemplate,
	isExempt,
	renderReport,
	run,
	section
} from '../../../scripts/contributing-check';

function body({
	marker = true,
	rootCause = 'The lookup used `entry.routeId`, which the response never has.',
	failing = '`expected "Route 72" to be in the document`',
	manual = 'Opened /stops/95_7 against Puget Sound and saw the heading.',
	boxes = ['x', 'x', 'x']
} = {}) {
	return [
		marker ? TEMPLATE_MARKER : '',
		'<!-- guidance -->',
		'',
		'Closes #888',
		'',
		'## What it does',
		'',
		'Shows the route heading.',
		'',
		'## Root cause',
		'',
		'<!-- In your own words. -->',
		rootCause,
		'',
		'## Testing',
		'',
		`- **Test failing on \`develop\` before this change:** <!-- The failing assertion. --> ${failing}`,
		`- **Manual check in the app:** <!-- What you did. --> ${manual}`,
		'- **Screenshots (UI changes only):** <!-- Before and after. -->',
		'',
		'## Checklist',
		'',
		...boxes.map((b, i) => `- [${b}] Item ${i + 1}.`),
		'',
		'## Notes for reviewers (optional)'
	].join('\n');
}

describe('isExempt', () => {
	it('exempts maintainers and bots only', () => {
		expect(isExempt('COLLABORATOR', 'User')).toBe(true);
		expect(isExempt('MEMBER', 'User')).toBe(true);
		expect(isExempt('OWNER', 'User')).toBe(true);
		expect(isExempt('CONTRIBUTOR', 'Bot')).toBe(true);
		expect(isExempt('CONTRIBUTOR', 'User')).toBe(false);
		expect(isExempt('FIRST_TIME_CONTRIBUTOR', 'User')).toBe(false);
	});
});

describe('section', () => {
	it('returns the text up to the next heading', () => {
		expect(section('## A\none\n## B\ntwo', 'A')).toBe('one');
		expect(section('## A\none', 'B')).toBeNull();
	});
});

describe('checkTemplate', () => {
	it('passes a filled-in template', () => {
		expect(checkTemplate(body(), { draft: false })).toEqual([]);
	});

	it('fails without the template marker and stops there', () => {
		const problems = checkTemplate(body({ marker: false }), { draft: false });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain("doesn't use the PR template");
	});

	it('treats guidance comments as empty', () => {
		const problems = checkTemplate(body({ rootCause: '', failing: '', manual: '' }), {
			draft: false
		});
		expect(problems.join('\n')).toContain('Root cause');
		expect(problems.join('\n')).toContain('fails on `develop`');
		expect(problems.join('\n')).toContain('running app');
	});

	it('accepts "n/a" for the failing test', () => {
		expect(checkTemplate(body({ failing: 'n/a' }), { draft: false })).toEqual([]);
	});

	it('requires every box when ready for review, but not on a draft', () => {
		const unchecked = body({ boxes: ['x', ' ', ' '] });
		expect(checkTemplate(unchecked, { draft: false })).toEqual([
			"2 checklist items are unchecked. Check every box, or keep the PR as Draft until they're true."
		]);
		expect(checkTemplate(unchecked, { draft: true })).toEqual([]);
	});
});

describe('checkAssignment', () => {
	const opened = '2026-12-24T10:00:00Z';

	it('passes when a linked issue was assigned to the author before the PR', () => {
		const issues = [{ number: 1, assignees: ['ana'], assignedToAuthorAt: '2026-12-23T10:00:00Z' }];
		expect(checkAssignment('ana', opened, issues)).toEqual([]);
	});

	it('fails with no linked issue', () => {
		expect(checkAssignment('ana', opened, [])[0]).toContain('No linked issue');
	});

	it('fails when the issue is not assigned to the author', () => {
		const issues = [{ number: 2, assignees: ['bob'], assignedToAuthorAt: null }];
		expect(checkAssignment('ana', opened, issues)).toEqual([
			"#2 isn't assigned to you. Ask on the issue and wait to be assigned before opening a PR."
		]);
	});

	it('fails when the author was assigned only after opening the PR', () => {
		const issues = [{ number: 3, assignees: ['ana'], assignedToAuthorAt: '2026-12-25T10:00:00Z' }];
		expect(checkAssignment('ana', opened, issues)[0]).toContain('after this PR was opened');
	});
});

describe('checkOpenPrs', () => {
	it('allows one open PR at a time', () => {
		expect(checkOpenPrs([])).toEqual([]);
		expect(checkOpenPrs([7, 9])).toEqual([
			'You have another open PR (#7, #9). Work on one issue at a time.'
		]);
	});
});

describe('renderReport', () => {
	it('starts with the marker and mentions the author when something fails', () => {
		const report = renderReport(['Fix this.'], 'ana', 'OneBusAway/wayfinder');
		expect(report.startsWith(REPORT_MARKER)).toBe(true);
		expect(report).toContain('@ana, this PR');
		expect(report).toContain(
			'https://github.com/OneBusAway/wayfinder/blob/develop/CONTRIBUTING.md'
		);
		expect(report).toContain('- Fix this.');
	});

	it('says thanks when nothing fails', () => {
		expect(renderReport([], 'ana', 'OneBusAway/wayfinder')).toContain('follows CONTRIBUTING.md');
	});
});

describe('run', () => {
	afterEach(() => vi.restoreAllMocks());

	function event(overrides: Record<string, unknown> = {}) {
		return {
			pull_request: {
				number: 10,
				body: body(),
				draft: false,
				created_at: '2026-12-24T10:00:00Z',
				author_association: 'CONTRIBUTOR',
				user: { login: 'ana', type: 'User' },
				...overrides
			},
			repository: { full_name: 'OneBusAway/wayfinder' }
		};
	}

	function mockGitHub(issues: unknown[], openPrs: unknown[]) {
		return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(
				JSON.stringify({
					data: {
						repository: {
							pullRequest: { closingIssuesReferences: { nodes: issues } },
							pullRequests: { nodes: openPrs }
						}
					}
				})
			)
		);
	}

	it('passes a PR on an issue assigned beforehand, with no other open PR', async () => {
		mockGitHub(
			[
				{
					number: 888,
					assignees: { nodes: [{ login: 'ana' }] },
					timelineItems: {
						nodes: [{ createdAt: '2026-12-23T10:00:00Z', assignee: { login: 'ana' } }]
					}
				}
			],
			[{ number: 10, author: { login: 'ana' } }]
		);
		expect(await run(event(), 'token')).toEqual([]);
	});

	it('reports the missing assignment and the other open PR together', async () => {
		mockGitHub(
			[{ number: 888, assignees: { nodes: [] }, timelineItems: { nodes: [] } }],
			[
				{ number: 10, author: { login: 'ana' } },
				{ number: 4, author: { login: 'ana' } },
				{ number: 5, author: { login: 'bob' } }
			]
		);
		const problems = await run(event(), 'token');
		expect(problems).toEqual([
			"#888 isn't assigned to you. Ask on the issue and wait to be assigned before opening a PR.",
			'You have another open PR (#4). Work on one issue at a time.'
		]);
	});

	it('skips maintainers without calling GitHub', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		expect(await run(event({ author_association: 'COLLABORATOR' }), 'token')).toEqual([]);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('throws when GitHub returns errors, so the workflow can tell a failed check from a failing PR', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ errors: [{ message: 'nope' }] }))
		);
		await expect(run(event(), 'token')).rejects.toThrow('GitHub API');
	});
});
