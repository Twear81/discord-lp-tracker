import { describe, it, expect } from 'vitest';
import { runExclusive } from './lock';

describe('runExclusive', () => {
	it('runs jobs one after the other, in call order', async () => {
		const events: string[] = [];
		const job = (name: string, ms: number) => async () => {
			events.push(`${name}:start`);
			await new Promise(resolve => setTimeout(resolve, ms));
			events.push(`${name}:end`);
			return name;
		};

		const results = await Promise.all([runExclusive(job('a', 20)), runExclusive(job('b', 1))]);

		expect(results).toEqual(['a', 'b']);
		expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
	});

	it('keeps going after a failed job and still reports its error', async () => {
		const failing = runExclusive(async () => { throw new Error('boom'); });
		const next = runExclusive(async () => 'ok');

		await expect(failing).rejects.toThrow('boom');
		await expect(next).resolves.toBe('ok');
	});
});
