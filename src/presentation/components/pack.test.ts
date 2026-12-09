import { describe, expect, it } from 'vitest';
import { viewMeasure, viewTexts } from '../inspect';
import { V2_LIMITS } from './limits';
import { packPlans, type Unit } from './pack';
import { splitLongText } from './split';
import { text, textParts, textWithThumbnail } from './v2';

const playerUnit = (index: number): Unit => ({
	children: [textWithThumbnail(`### Player ${index}\n${'stats '.repeat(30)}`, 'https://example.test/x.png'), text('line a', 'line b')!],
});

const plan = (count: number) => ({
	accent: 0x123456,
	header: { children: [text('# Title')!] },
	continuation: { children: [text('-# Title (continued)')!] },
	units: Array.from({ length: count }, (_, index) => playerUnit(index + 1)),
});

describe('packPlans', () => {
	it('keeps a small recap in a single message and container', () => {
		const views = packPlans([plan(3)]);
		expect(views).toHaveLength(1);
		expect(views[0].components).toHaveLength(1);
	});

	it('splits a recap of many players without losing nor reordering any, within the limits', () => {
		const views = packPlans([plan(120)]);
		expect(views.length).toBeGreaterThan(1);
		for (const view of views) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
		}
		const players = views.flatMap(viewTexts).flatMap(content => [...content.matchAll(/### Player (\d+)/g)].map(match => Number(match[1])));
		expect(players).toEqual(Array.from({ length: 120 }, (_, index) => index + 1));
		// The title opens the first message only; the others say they continue.
		expect(viewTexts(views[0])[0]).toBe('# Title');
		expect(viewTexts(views[1])[0]).toBe('-# Title (continued)');
		expect(views.flatMap(viewTexts).filter(content => content === '# Title')).toHaveLength(1);
	});

	it('lets several plans share a message when they fit', () => {
		const views = packPlans([plan(1), plan(1)]);
		expect(views).toHaveLength(1);
		expect(views[0].components).toHaveLength(2);
	});

	it('breaks a unit that cannot fit an empty message instead of dropping it', () => {
		const huge: Unit = { children: Array.from({ length: 30 }, (_, index) => textWithThumbnail(`part ${index}`, 'https://example.test/x.png')) };
		const views = packPlans([{ accent: 0, units: [huge] }]);
		expect(views.length).toBeGreaterThan(1);
		expect(views.flatMap(viewTexts)).toHaveLength(30);
		for (const view of views) expect(viewMeasure(view).components).toBeLessThanOrEqual(V2_LIMITS.components);
	});

	it('splits an over-long text instead of truncating it', () => {
		const content = Array.from({ length: 400 }, (_, index) => `line ${index} ${'x'.repeat(20)}`).join('\n');
		const parts = splitLongText(content);
		expect(parts.length).toBeGreaterThan(1);
		expect(parts.join('\n')).toBe(content);
		const views = packPlans([{ accent: 0, units: [{ children: textParts(content) }] }]);
		expect(views.flatMap(viewTexts).join('\n')).toBe(content);
		for (const view of views) expect(viewMeasure(view).chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
	});

	it('hard-cuts a single line longer than the limit without losing characters', () => {
		const content = 'y'.repeat(7000);
		expect(splitLongText(content).join('')).toBe(content);
	});
});
