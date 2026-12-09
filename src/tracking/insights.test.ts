import { describe, expect, it } from 'vitest';
import { computeStreak, isNewRecord } from './insights';

const W = true;
const L = false;

describe('computeStreak', () => {
	it('only speaks at milestones', () => {
		expect(computeStreak([W, W, L])).toBeNull();
		expect(computeStreak([W, W, W, L])).toEqual({ kind: 'win', count: 3 });
		expect(computeStreak([W, W, W, W, L])).toBeNull();
		expect(computeStreak([W, W, W, W, W])).toEqual({ kind: 'win', count: 5 });
		expect(computeStreak([L, L, L, W])).toEqual({ kind: 'loss', count: 3 });
	});

	it('celebrates the end of a long losing streak, once', () => {
		expect(computeStreak([W, L, L, L, L, W])).toEqual({ kind: 'lossEnded', count: 4 });
		expect(computeStreak([W, L, L, W])).toBeNull();
		// A second win in a row is not the end of the streak any more.
		expect(computeStreak([W, W, L, L, L])).toBeNull();
	});

	it('handles a history that is only the current game', () => {
		expect(computeStreak([])).toBeNull();
		expect(computeStreak([W])).toBeNull();
	});
});

describe('isNewRecord', () => {
	const history = (lps: number[]) => lps.map(lp => ({ tier: 'GOLD', rank: 'II', lp }));
	const gold = (leaguePoints: number) => ({ tier: 'GOLD', rank: 'II', leaguePoints });

	it('needs a rank strictly above every earlier one', () => {
		expect(isNewRecord(gold(80), history([10, 20, 30, 40, 50]))).toBe(true);
		expect(isNewRecord(gold(50), history([10, 20, 30, 40, 50]))).toBe(false);
		expect(isNewRecord({ tier: 'GOLD', rank: 'I', leaguePoints: 0 }, history([10, 20, 99, 40, 50]))).toBe(true);
	});

	it('needs some history and a known rank', () => {
		expect(isNewRecord(gold(80), history([10, 20]))).toBe(false);
		expect(isNewRecord(null, history([10, 20, 30, 40, 50]))).toBe(false);
	});
});
