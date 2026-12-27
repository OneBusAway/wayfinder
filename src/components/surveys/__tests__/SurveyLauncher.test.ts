import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { beforeEach, expect, test, vi } from 'vitest';
import { showSurveyModal, surveyStore } from '$stores/surveyStore';
import SurveyLauncher from '../SurveyLauncher.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const survey = {
	id: 1,
	name: 'Rider Survey',
	show_on_map: true,
	questions: [{ id: 1, content: { label_text: 'How was your trip?' } }]
};

beforeEach(() => {
	surveyStore.set(null);
	showSurveyModal.set(false);
});

test('offers a survey meant for the map', async () => {
	surveyStore.set(survey as never);
	render(SurveyLauncher);
	expect(screen.getByRole('heading', { name: 'Rider Survey' })).toBeInTheDocument();
	expect(screen.getByText('How was your trip?')).toBeInTheDocument();

	await userEvent.click(screen.getByRole('button', { name: 'Take Survey' }));
	expect(get(showSurveyModal)).toBe(true);
});

test('says nothing of a survey that is not', () => {
	surveyStore.set({ ...survey, show_on_map: false } as never);
	render(SurveyLauncher);
	expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
