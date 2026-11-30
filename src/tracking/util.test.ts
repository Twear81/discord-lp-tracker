import { describe, it, expect } from 'vitest';
import {
	calculateLPDifference,
	getAbsoluteLP,
	getDisplayRank,
	getDurationString,
	getPurgeCutoffDate,
	getLPGainFromSnapshot,
	getNewMatchIds,
	planMatches,
	isRankUpdatePending,
	RANK_UPDATE_GRACE_MS,
	isGameDurationValid,
	isTimestampInRecapRange,
	getEndingRecapRangeStart,
	getRecapRangeStart,
	MIN_GAME_DURATION_SECONDS,
	RECAP_CUTOFF_HOUR,
	RECAP_CUTOFF_MINUTE,
} from './util';

describe('getAbsoluteLP', () => {
	it('maps IRON IV 0 LP to 0', () => {
		expect(getAbsoluteLP('IRON', 'IV', 0)).toBe(0);
	});

	it('accounts for division and LP within a tier', () => {
		// IRON tier, rank I (3 * 100) + 50 LP
		expect(getAbsoluteLP('IRON', 'I', 50)).toBe(350);
		expect(getAbsoluteLP('BRONZE', 'IV', 0)).toBe(400);
		expect(getAbsoluteLP('SILVER', 'I', 100)).toBe(1200);
	});

	it('peaks at DIAMOND I below the MASTER band', () => {
		// 6 tiers * 400 + rank I (300) + 0 LP
		expect(getAbsoluteLP('DIAMOND', 'I', 0)).toBe(2700);
	});

	it('treats MASTER and above as one continuous 2800+ ladder', () => {
		expect(getAbsoluteLP('MASTER', 'I', 500)).toBe(2800 + 500);
		expect(getAbsoluteLP('GRANDMASTER', 'I', 520)).toBe(2800 + 520);
		expect(getAbsoluteLP('CHALLENGER', 'I', 1200)).toBe(2800 + 1200);
	});

	it('does not count a MASTER -> GRANDMASTER promotion as +1000 LP', () => {
		expect(calculateLPDifference('I', 'I', 'MASTER', 'GRANDMASTER', 499, 520)).toBe(21);
		expect(calculateLPDifference('I', 'I', 'GRANDMASTER', 'MASTER', 505, 480)).toBe(-25);
	});

	it('returns 0 for unknown tier or division', () => {
		expect(getAbsoluteLP('UNRANKED', 'I', 50)).toBe(0);
		expect(getAbsoluteLP('GOLD', 'IX', 10)).toBe(0);
	});

	it('is case-insensitive', () => {
		expect(getAbsoluteLP('gold', 'i', 10)).toBe(getAbsoluteLP('GOLD', 'I', 10));
	});
});

describe('calculateLPDifference', () => {
	it('computes LP gained within the same division', () => {
		expect(calculateLPDifference('IV', 'IV', 'GOLD', 'GOLD', 50, 75)).toBe(25);
	});

	it('computes LP lost within the same division', () => {
		expect(calculateLPDifference('IV', 'IV', 'GOLD', 'GOLD', 75, 50)).toBe(-25);
	});

	it('accounts for division changes', () => {
		// GOLD I 75 = 3*400 + 300 + 75 = 1575 ; PLATINUM IV 0 = 4*400 = 1600
		expect(calculateLPDifference('I', 'IV', 'GOLD', 'PLATINUM', 75, 0)).toBe(25);
		// SILVER II 0 = 700 ; SILVER III 0 = 600
		expect(calculateLPDifference('II', 'III', 'SILVER', 'SILVER', 0, 0)).toBe(-100);
	});

	it('returns 0 when any input is missing', () => {
		expect(calculateLPDifference('', 'IV', 'GOLD', 'GOLD', 50, 75)).toBe(0);
		expect(calculateLPDifference('IV', 'IV', '', 'GOLD', 50, 75)).toBe(0);
	});
});

describe('isGameDurationValid', () => {
	it('rejects games shorter than the remake threshold', () => {
		expect(isGameDurationValid(MIN_GAME_DURATION_SECONDS - 1)).toBe(false);
	});

	it('accepts games at or above the threshold', () => {
		expect(isGameDurationValid(MIN_GAME_DURATION_SECONDS)).toBe(true);
		expect(isGameDurationValid(2400)).toBe(true);
	});
});

describe('isTimestampInRecapRange', () => {
	it('accepts timestamps in the future', () => {
		expect(isTimestampInRecapRange(Date.now() + 60 * 60 * 1000)).toBe(true);
	});

	it('accepts second-precision timestamps', () => {
		expect(isTimestampInRecapRange(Math.floor(Date.now() / 1000))).toBe(true);
	});

	it('rejects timestamps older than any possible cutoff', () => {
		// The cutoff is at most yesterday at RECAP_CUTOFF_HOUR:RECAP_CUTOFF_MINUTE,
		// i.e. less than 24h ago — 26h ago is always out of range.
		expect(isTimestampInRecapRange(Date.now() - 26 * 60 * 60 * 1000)).toBe(false);
	});

	it('treats the daily cutoff as inclusive', () => {
		const now = new Date();
		const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate(), RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE, 0, 0);
		if (now.getHours() < RECAP_CUTOFF_HOUR || (now.getHours() === RECAP_CUTOFF_HOUR && now.getMinutes() < RECAP_CUTOFF_MINUTE)) {
			cutoff.setDate(cutoff.getDate() - 1);
		}
		expect(isTimestampInRecapRange(cutoff.getTime())).toBe(true);
		expect(isTimestampInRecapRange(cutoff.getTime() - 1)).toBe(false);
	});
});

describe('getRecapRangeStart', () => {
	it('starts at the latest reset', () => {
		expect(getRecapRangeStart(new Date(2026, 10, 29, 20, 0))).toEqual(new Date(2026, 10, 29, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE));
		expect(getRecapRangeStart(new Date(2026, 10, 29, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE))).toEqual(new Date(2026, 10, 29, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE));
		expect(getRecapRangeStart(new Date(2026, 10, 29, 2, 0))).toEqual(new Date(2026, 10, 28, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE));
	});
});

describe('getEndingRecapRangeStart', () => {
	it('covers the previous day when the morning recap runs at, or a bit after, the reset', () => {
		const yesterdayReset = new Date(2026, 10, 28, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE);
		expect(getEndingRecapRangeStart(new Date(2026, 10, 29, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE))).toEqual(yesterdayReset);
		expect(getEndingRecapRangeStart(new Date(2026, 10, 29, RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE + 10))).toEqual(yesterdayReset);
	});
});

describe('getDurationString', () => {
	it('formats minutes and zero-padded seconds', () => {
		expect(getDurationString(0)).toBe('0:00');
		expect(getDurationString(65)).toBe('1:05');
		expect(getDurationString(3661)).toBe('61:01');
	});
});

describe('getDisplayRank', () => {
	it('hides the division for unranked and apex tiers', () => {
		expect(getDisplayRank('UNRANKED', 'I')).toBe('');
		expect(getDisplayRank('MASTER', 'I')).toBe('');
		expect(getDisplayRank('CHALLENGER', 'I')).toBe('');
	});

	it('shows the division for regular tiers', () => {
		expect(getDisplayRank('GOLD', 'II')).toBe(' II');
	});
});

describe('getPurgeCutoffDate', () => {
	it('keeps the last 24 full months, not everything since January of N-2', () => {
		// Cron fires on the 1st of the month at 00:00.
		const cutoff = getPurgeCutoffDate(new Date(2026, 10, 1, 0, 0), 2);
		expect(cutoff).toEqual(new Date(2024, 10, 1));
	});

	it('cuts on the 1st of the month whatever the current day', () => {
		expect(getPurgeCutoffDate(new Date(2026, 0, 31, 23, 59), 2)).toEqual(new Date(2024, 0, 1));
	});
});

describe('getLPGainFromSnapshot', () => {
	const snapshot = { oldRank: 'IV', oldTier: 'GOLD', oldLP: 80, currentRank: 'III', currentTier: 'GOLD', currentLP: 2 };

	it('computes the gain across a division', () => {
		expect(getLPGainFromSnapshot(snapshot)).toBe(22);
	});

	it('returns null when the previous rank is unknown', () => {
		expect(getLPGainFromSnapshot({ ...snapshot, oldRank: null, oldTier: null, oldLP: null })).toBeNull();
	});
});

describe('isRankUpdatePending', () => {
	const stored = { currentRank: 'II', currentTier: 'GOLD', currentLP: 50 };
	const now = Date.UTC(2026, 10, 4, 20, 0);
	const endedFiveMinAgo = now - 5 * 60 * 1000;

	it('waits while Riot still returns the pre-game rank', () => {
		expect(isRankUpdatePending(stored, { rank: 'II', tier: 'GOLD', leaguePoints: 50 }, endedFiveMinAgo, now)).toBe(true);
	});

	it('proceeds once the LP changed', () => {
		expect(isRankUpdatePending(stored, { rank: 'II', tier: 'GOLD', leaguePoints: 72 }, endedFiveMinAgo, now)).toBe(false);
	});

	it('gives up waiting after the grace window', () => {
		const endedLongAgo = now - RANK_UPDATE_GRACE_MS - 1;
		expect(isRankUpdatePending(stored, { rank: 'II', tier: 'GOLD', leaguePoints: 50 }, endedLongAgo, now)).toBe(false);
	});

	it('accepts game end timestamps in seconds', () => {
		expect(isRankUpdatePending(stored, { rank: 'II', tier: 'GOLD', leaguePoints: 50 }, Math.floor(endedFiveMinAgo / 1000), now)).toBe(true);
	});

	it('does not wait for unranked players or players in placements', () => {
		expect(isRankUpdatePending(stored, undefined, endedFiveMinAgo, now)).toBe(false);
		expect(isRankUpdatePending({ currentRank: null, currentTier: null, currentLP: null }, { rank: 'IV', tier: 'IRON', leaguePoints: 0 }, endedFiveMinAgo, now)).toBe(false);
	});
});

describe('getNewMatchIds', () => {
	it('returns nothing when the latest match is already known', () => {
		expect(getNewMatchIds(['m3', 'm2', 'm1'], 'm3')).toEqual([]);
	});

	it('returns the matches played since the known one, oldest first', () => {
		expect(getNewMatchIds(['m5', 'm4', 'm3', 'm2'], 'm3')).toEqual(['m4', 'm5']);
	});

	it('takes the whole list when the known match fell out of it', () => {
		expect(getNewMatchIds(['m9', 'm8', 'm7'], 'm1')).toEqual(['m7', 'm8', 'm9']);
	});

	it('only takes the latest match when no match is known yet', () => {
		expect(getNewMatchIds(['m2', 'm1'], null)).toEqual(['m2']);
		expect(getNewMatchIds([], null)).toEqual([]);
	});
});

describe('planMatches', () => {
	it('gives the rank update to the latest game of each queue only', () => {
		expect(planMatches(['SOLO', null, 'SOLO', 'FLEX', null])).toEqual(['catch-up', 'skip', 'latest', 'latest', 'skip']);
	});

	it('treats a single tracked game as the latest', () => {
		expect(planMatches(['SOLO'])).toEqual(['latest']);
		expect(planMatches([])).toEqual([]);
	});
});
