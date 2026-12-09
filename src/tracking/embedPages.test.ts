import { describe, it, expect } from 'vitest';
import { EMBED_LIMITS, paginateLines } from './embedPages';

describe('paginateLines', () => {
	it('joins lines and splits before exceeding the limit', () => {
		expect(paginateLines(['aaa', 'bbb', 'ccc'], '\n', 7)).toEqual(['aaa\nbbb', 'ccc']);
	});

	it('keeps every line, in order', () => {
		const lines = Array.from({ length: 100 }, (_, i) => `line ${i} `.repeat(10));
		const pages = paginateLines(lines, '\n\n', EMBED_LIMITS.description);
		expect(pages.join('\n\n')).toBe(lines.join('\n\n'));
		for (const page of pages) expect(page.length).toBeLessThanOrEqual(EMBED_LIMITS.description);
	});

	it('returns no page for no lines', () => {
		expect(paginateLines([], '\n', 10)).toEqual([]);
	});
});
