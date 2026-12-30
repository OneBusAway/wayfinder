import { afterEach, expect, test } from 'vitest';
import { focusPanel } from '../panelFocus';

afterEach(() => (document.body.innerHTML = ''));

const focused = () => document.activeElement?.id;

test('goes to the heading of the panel that opened, and not of the one leaving', () => {
	document.body.innerHTML = `
		<div data-panel inert><h2 id="old" data-panel-heading tabindex="-1"></h2></div>
		<div data-panel><h2 id="new" data-panel-heading tabindex="-1"></h2></div>`;
	focusPanel('home');
	expect(focused()).toBe('new');
});

test('goes back to what had opened the panel that closed', () => {
	document.body.innerHTML = `
		<h2 id="heading" data-panel-heading tabindex="-1"></h2>
		<button id="other" data-opens="stop:1_2"></button>
		<button id="opener" data-opens="stop:1_1"></button>`;
	focusPanel('stop:1_1');
	expect(focused()).toBe('opener');
	(document.activeElement as HTMLElement).blur();
	focusPanel('stop:gone');
	expect(focused()).toBe('heading');
});

test('passes over what is hidden or disabled, for the heading', () => {
	document.body.innerHTML = `
		<button data-opens="tripPlanner" data-hidden></button>
		<button data-opens="tripPlanner" disabled></button>
		<h2 data-panel-heading data-hidden tabindex="-1"></h2>
		<h2 id="heading" data-panel-heading tabindex="-1"></h2>`;
	for (const element of document.querySelectorAll('button, h2')) {
		element.checkVisibility = () => !element.hasAttribute('data-hidden');
	}
	focusPanel('tripPlanner');
	expect(focused()).toBe('heading');
});

test('leaves the focus in a dialog, or where the panel has put it', () => {
	document.body.innerHTML = `
		<div role="dialog"><button id="ok"></button></div>
		<div data-panel>
			<h2 data-panel-heading tabindex="-1"></h2><input id="field" />
		</div>`;
	for (const id of ['ok', 'field']) {
		document.getElementById(id)!.focus();
		focusPanel('home');
		expect(focused()).toBe(id);
	}
});
