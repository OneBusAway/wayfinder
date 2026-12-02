/* eslint-disable no-restricted-syntax */
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import SurveyBanner from '../SurveyBanner.svelte';

vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key) => key);
			return { unsubscribe: () => {} };
		})
	}
}));

function surveyWithHero(content, { required = true } = {}) {
	return {
		id: 7,
		name: 'How easy is OneBusAway to use?',
		questions: [{ id: 1, required, content }]
	};
}

const radioContent = {
	type: 'radio',
	label_text: 'How easy was it to navigate and use the app?',
	options: ['Very Easy', 'Neutral', 'Very Difficult']
};

function defaultProps(overrides = {}) {
	return {
		onHeroQuestionChange: vi.fn(),
		onSkip: vi.fn(),
		onSubmit: vi.fn().mockResolvedValue(undefined),
		stopSurvey: surveyWithHero(radioContent),
		...overrides
	};
}

describe('SurveyBanner — collapsed', () => {
	let user;

	beforeEach(() => {
		user = userEvent.setup();
	});

	test('renders nothing when the survey has no questions', () => {
		const { container } = render(SurveyBanner, {
			props: defaultProps({ stopSurvey: { id: 7, name: 'Empty', questions: [] } })
		});

		expect(container.textContent.trim()).toBe('');
	});

	test('shows the survey name and the hero question, collapsed by default', () => {
		render(SurveyBanner, { props: defaultProps() });

		expect(screen.getByText('How easy is OneBusAway to use?')).toBeInTheDocument();
		expect(screen.getByText(radioContent.label_text)).toBeInTheDocument();

		const toggle = screen.getByRole('button', { name: /survey.expand/ });
		expect(toggle).toHaveAttribute('aria-expanded', 'false');

		// The answer options belong to the body, which is collapsed.
		expect(screen.queryByLabelText('Very Easy')).not.toBeInTheDocument();
	});

	test('renders no heading elements', () => {
		render(SurveyBanner, { props: defaultProps() });

		expect(screen.queryAllByRole('heading')).toHaveLength(0);
	});

	test('toggling expands the banner and updates aria-expanded', async () => {
		render(SurveyBanner, { props: defaultProps() });

		await user.click(screen.getByRole('button', { name: /survey.expand/ }));

		expect(screen.getByRole('button', { name: /survey.collapse/ })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		expect(screen.getByLabelText('Very Easy')).toBeInTheDocument();
	});

	test('dismiss calls onSkip and not the submit handler', async () => {
		const props = defaultProps();
		render(SurveyBanner, { props });

		await user.click(screen.getByRole('button', { name: 'survey.dismiss' }));

		expect(props.onSkip).toHaveBeenCalledTimes(1);
		expect(props.onSubmit).not.toHaveBeenCalled();
	});
});

describe('SurveyBanner — expanded', () => {
	let user;

	beforeEach(() => {
		user = userEvent.setup();
	});

	async function renderExpanded(overrides = {}) {
		const props = defaultProps(overrides);
		render(SurveyBanner, { props });
		await user.click(screen.getByRole('button', { name: /survey.expand/ }));
		return props;
	}

	test('submit is disabled until an answer is selected', async () => {
		await renderExpanded();

		const submitButton = screen.getByRole('button', { name: 'survey.submit' });
		expect(submitButton).toBeDisabled();

		await user.click(screen.getByLabelText('Very Easy'));

		expect(submitButton).toBeEnabled();
	});

	test('reports the resolved answer upward, not the event', async () => {
		const props = await renderExpanded();

		await user.click(screen.getByLabelText('Neutral'));

		expect(props.onHeroQuestionChange).toHaveBeenCalledWith('Neutral');
	});

	test('never shows the required message unprompted', async () => {
		// Submit stays disabled until answered (canSubmit), so the banner never
		// passes an error flag to SurveyQuestion -- the required-answer message
		// is unreachable by design, not just by this test's interactions.
		await renderExpanded();

		expect(screen.queryByText('survey.required_answer')).not.toBeInTheDocument();

		await user.click(screen.getByLabelText('Very Easy'));
		expect(screen.queryByText('survey.required_answer')).not.toBeInTheDocument();
	});

	test('checkbox answers accumulate and unchecking removes them', async () => {
		const props = await renderExpanded({
			stopSurvey: surveyWithHero({
				type: 'checkbox',
				label_text: 'Which amenities does this stop have?',
				options: ['Shelter', 'Bench', 'Lighting']
			})
		});

		const submitButton = screen.getByRole('button', { name: 'survey.submit' });

		await user.click(screen.getByLabelText('Shelter'));
		await user.click(screen.getByLabelText('Bench'));
		expect(props.onHeroQuestionChange).toHaveBeenLastCalledWith(['Shelter', 'Bench']);

		await user.click(screen.getByLabelText('Shelter'));
		expect(props.onHeroQuestionChange).toHaveBeenLastCalledWith(['Bench']);
		expect(submitButton).toBeEnabled();

		await user.click(screen.getByLabelText('Bench'));
		expect(props.onHeroQuestionChange).toHaveBeenLastCalledWith([]);
		expect(submitButton).toBeDisabled();
	});

	test('a label question can be submitted with no answer', async () => {
		const props = await renderExpanded({
			stopSurvey: surveyWithHero(
				{ type: 'label', label_text: 'Thanks for riding with us.' },
				{ required: false }
			)
		});

		const submitButton = screen.getByRole('button', { name: 'survey.submit' });
		expect(submitButton).toBeEnabled();

		await user.click(submitButton);
		expect(props.onSubmit).toHaveBeenCalledTimes(1);
	});

	test('an external_survey question renders a link and no submit button', async () => {
		await renderExpanded({
			stopSurvey: surveyWithHero({
				type: 'external_survey',
				label_text: 'Take our rider survey',
				url: 'https://example.com/survey'
			})
		});

		expect(screen.getByRole('link', { name: 'Take our rider survey' })).toHaveAttribute(
			'href',
			'https://example.com/survey'
		);
		expect(screen.queryByRole('button', { name: 'survey.submit' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'survey.next' })).not.toBeInTheDocument();
	});

	test('an external_survey question with an unsafe URL does not render a clickable link', async () => {
		await renderExpanded({
			stopSurvey: surveyWithHero({
				type: 'external_survey',
				label_text: 'Take our rider survey',
				url: 'javascript:alert(1)'
			})
		});

		expect(screen.queryByRole('link', { name: 'Take our rider survey' })).not.toBeInTheDocument();
		expect(screen.getAllByText('Take our rider survey')).toHaveLength(2);
	});

	test('reads "next" when the survey has more questions', async () => {
		const stopSurvey = surveyWithHero(radioContent);
		stopSurvey.questions.push({ id: 2, content: { type: 'text', label_text: 'Anything else?' } });
		await renderExpanded({ stopSurvey });

		expect(screen.getByRole('button', { name: 'survey.next' })).toBeInTheDocument();
	});

	test('submit is disabled while in flight and the handler is called once', async () => {
		let release;
		const onSubmit = vi.fn(() => new Promise((resolve) => (release = resolve)));
		await renderExpanded({ onSubmit });

		await user.click(screen.getByLabelText('Very Easy'));
		const submitButton = screen.getByRole('button', { name: 'survey.submit' });

		await user.click(submitButton);
		expect(submitButton).toBeDisabled();

		release();
		await vi.waitFor(() => expect(submitButton).toBeEnabled());
		expect(onSubmit).toHaveBeenCalledTimes(1);
	});

	test('a rejected submit shows the failure message and re-enables submit', async () => {
		await renderExpanded({
			onSubmit: vi.fn().mockRejectedValue(new Error('network down'))
		});

		await user.click(screen.getByLabelText('Very Easy'));
		await user.click(screen.getByRole('button', { name: 'survey.submit' }));

		await vi.waitFor(() => expect(screen.getByText('survey.submit_failed')).toBeInTheDocument());
		expect(screen.getByRole('button', { name: 'survey.submit' })).toBeEnabled();
	});
});
