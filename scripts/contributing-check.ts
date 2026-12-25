// Checks that a pull request follows CONTRIBUTING.md and the PR template, for the
// "Contributing check" workflow. It has no dependencies and runs with Node 24's built-in
// TypeScript support:
//
//   node scripts/contributing-check.ts --report report.md
//
// It reads the pull_request event from GITHUB_EVENT_PATH and asks the GitHub API (with
// GITHUB_TOKEN) about the linked issues and the author's other open PRs. It prints a
// Markdown report and exits 0 when the PR follows the rules, 1 when it doesn't, and 2 when
// the check itself failed.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TEMPLATE_MARKER = '<!-- wayfinder-pr-template:v1 -->';
export const REPORT_MARKER = '<!-- wayfinder-contributing-check -->';

const EXEMPT_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

export interface LinkedIssue {
	number: number;
	assignees: string[];
	/** When the PR author was first assigned to the issue, or null if never. */
	assignedToAuthorAt: string | null;
}

/** Maintainers and bots don't need to follow the contributor rules. */
export function isExempt(authorAssociation: string, userType: string): boolean {
	return userType === 'Bot' || EXEMPT_ASSOCIATIONS.has(authorAssociation);
}

/** Removes HTML comments, which hold the template's guidance. */
export function stripComments(markdown: string): string {
	return markdown.replace(/<!--[\s\S]*?-->/g, '');
}

/** The text under a `## heading`, up to the next `## ` heading. */
export function section(markdown: string, heading: string): string | null {
	const lines = markdown.split(/\r?\n/);
	const start = lines.findIndex(
		(line) => line.trim().toLowerCase() === `## ${heading}`.toLowerCase()
	);
	if (start === -1) return null;
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => line.startsWith('## '));
	return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The value after a `- **Label:**` bullet, with comments removed. */
function bulletValue(text: string, label: string): string | null {
	const line = text.split(/\r?\n/).find((l) => l.includes(`**${label}`));
	if (line === undefined) return null;
	const afterLabel = line.slice(line.indexOf('**', line.indexOf(`**${label}`) + 2) + 2);
	return afterLabel.replace(/^:\s*/, '').trim();
}

export function checkTemplate(body: string, { draft }: { draft: boolean }): string[] {
	if (!body.includes(TEMPLATE_MARKER)) {
		return [
			"The description doesn't use the PR template. Edit it and paste in `.github/pull_request_template.md`, keeping its first line."
		];
	}
	const text = stripComments(body);
	const problems: string[] = [];

	const rootCause = section(text, 'Root cause');
	if (rootCause === null || rootCause.trim() === '') {
		problems.push('**Root cause** is empty. Explain, in your own words, why the problem happens.');
	}

	const testing = section(text, 'Testing');
	if (testing === null) {
		problems.push('The **Testing** section is missing.');
	} else {
		if (!bulletValue(testing, 'Test failing on `develop` before this change')) {
			problems.push(
				'**Testing:** paste the assertion that fails on `develop` before your change, or write "n/a" if this isn\'t a bug fix.'
			);
		}
		if (!bulletValue(testing, 'Manual check in the app')) {
			problems.push(
				'**Testing:** describe what you checked in the running app, and against which server or region.'
			);
		}
	}

	if (!draft) {
		const checklist = section(text, 'Checklist') ?? '';
		const unchecked = checklist.split(/\r?\n/).filter((line) => /^\s*- \[ \]/.test(line));
		if (unchecked.length > 0) {
			problems.push(
				`${unchecked.length} checklist item${unchecked.length === 1 ? ' is' : 's are'} unchecked. Check every box, or keep the PR as Draft until they're true.`
			);
		}
	}
	return problems;
}

export function checkAssignment(
	author: string,
	prCreatedAt: string,
	issues: LinkedIssue[]
): string[] {
	if (issues.length === 0) {
		return ['No linked issue. Add "Closes #N" for the issue assigned to you.'];
	}
	const ok = issues.some(
		(issue) =>
			issue.assignees.includes(author) &&
			issue.assignedToAuthorAt !== null &&
			issue.assignedToAuthorAt <= prCreatedAt
	);
	if (ok) return [];
	return issues.map((issue) =>
		issue.assignees.includes(author) && issue.assignedToAuthorAt !== null
			? `#${issue.number} was assigned to you after this PR was opened. Wait to be assigned before opening a PR.`
			: `#${issue.number} isn't assigned to you. Ask on the issue and wait to be assigned before opening a PR.`
	);
}

export function checkOpenPrs(otherOpenPrs: number[]): string[] {
	if (otherOpenPrs.length === 0) return [];
	const list = otherOpenPrs.map((n) => `#${n}`).join(', ');
	return [`You have another open PR (${list}). Work on one issue at a time.`];
}

export function renderReport(problems: string[], author: string, repo: string): string {
	if (problems.length === 0) {
		return `${REPORT_MARKER}\nThis PR follows CONTRIBUTING.md and the PR template. Thanks!\n`;
	}
	const mention = /^[A-Za-z0-9-]+$/.test(author) ? `@${author}, this` : 'This';
	const items = problems.map((p) => `- ${p}`).join('\n');
	return `${REPORT_MARKER}\n${mention} PR doesn't follow [CONTRIBUTING.md](https://github.com/${repo}/blob/develop/CONTRIBUTING.md) yet:\n\n${items}\n\nThis comment updates when you edit the description or push.\n`;
}

// ------------------------------------------------------------------ GitHub

const QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 10) {
        nodes {
          number
          assignees(first: 10) { nodes { login } }
          timelineItems(itemTypes: [ASSIGNED_EVENT], first: 50) {
            nodes { ... on AssignedEvent { createdAt assignee { ... on User { login } } } }
          }
        }
      }
    }
    pullRequests(states: OPEN, first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { number author { login } }
    }
  }
}`;

interface PullRequestEvent {
	pull_request: {
		number: number;
		body: string | null;
		draft: boolean;
		created_at: string;
		author_association: string;
		user: { login: string; type: string };
	};
	repository: { full_name: string };
}

async function graphql(token: string, variables: Record<string, unknown>) {
	const response = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify({ query: QUERY, variables })
	});
	const json = await response.json();
	if (!response.ok || json.errors) {
		throw new Error(`GitHub API: ${response.status} ${JSON.stringify(json.errors ?? json)}`);
	}
	return json.data;
}

export async function run(event: PullRequestEvent, token: string): Promise<string[]> {
	const pr = event.pull_request;
	const author = pr.user.login;
	if (isExempt(pr.author_association, pr.user.type)) return [];

	const [owner, name] = event.repository.full_name.split('/');
	const data = await graphql(token, { owner, name, number: pr.number });
	const repo = data.repository;

	const issues: LinkedIssue[] = repo.pullRequest.closingIssuesReferences.nodes.map(
		(issue: {
			number: number;
			assignees: { nodes: { login: string }[] };
			timelineItems: { nodes: { createdAt: string; assignee: { login?: string } | null }[] };
		}) => ({
			number: issue.number,
			assignees: issue.assignees.nodes.map((a) => a.login),
			assignedToAuthorAt:
				issue.timelineItems.nodes.find((e) => e.assignee?.login === author)?.createdAt ?? null
		})
	);
	const otherOpenPrs: number[] = repo.pullRequests.nodes
		.filter(
			(p: { number: number; author: { login: string } | null }) =>
				p.author?.login === author && p.number !== pr.number
		)
		.map((p: { number: number }) => p.number);

	return [
		...checkAssignment(author, pr.created_at, issues),
		...checkTemplate(pr.body ?? '', { draft: pr.draft }),
		...checkOpenPrs(otherOpenPrs)
	];
}

async function main() {
	const reportPath = process.argv[process.argv.indexOf('--report') + 1];
	const event: PullRequestEvent = JSON.parse(
		readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')
	);
	let problems: string[];
	try {
		problems = await run(event, process.env.GITHUB_TOKEN ?? '');
	} catch (error) {
		console.error(error);
		process.exit(2);
	}
	const report = renderReport(problems, event.pull_request.user.login, event.repository.full_name);
	if (process.argv.includes('--report') && reportPath) writeFileSync(reportPath, report);
	console.log(report);
	process.exit(problems.length === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main();
}
