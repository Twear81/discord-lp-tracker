import { describe, it, expect } from 'vitest';
import {
	calculateLeagueStats,
	calculateTFTStats,
	getBestMonth,
	getLongestWinStreak,
	getPeakRank,
	getStartAndEndRanks,
	getPeriodRange,
	getPreviousMonth,
	getTopEntries,
	RecapGame,
	RecapLeagueGame,
	RecapTFTGame,
	splitTraits,
} from './recapStats';

const at = (month: number, day: number) => new Date(2026, month - 1, day, 20, 0).getTime();

let matchCounter = 0;
const game = (overrides: Partial<RecapGame> = {}): RecapGame => ({
	matchId: `EUW1_${++matchCounter}`,
	gameEndTimestamp: at(3, 1),
	gameDurationSeconds: 1800,
	win: true,
	lpGain: 20,
	tierBefore: null,
	rankBefore: null,
	lpBefore: null,
	rankAfter: null,
	tierAfter: null,
	lpAfter: null,
	...overrides,
});

const leagueGame = (overrides: Partial<RecapLeagueGame> = {}): RecapLeagueGame => ({
	...game(),
	kills: 5, deaths: 2, assists: 8, totalCS: 180, scoreRating: 7,
	teamRankPosition: 0, championName: 'Ahri',
	...overrides,
});

const tftGame = (overrides: Partial<RecapTFTGame> = {}): RecapTFTGame => ({
	...game(),
	placement: 3, level: 8, mainTraits: 'Bruiser, Sorcerer',
	...overrides,
});

describe('getLongestWinStreak', () => {
	it('follows the chronological order, not the input order', () => {
		const games = [
			game({ gameEndTimestamp: at(3, 4), win: true }),
			game({ gameEndTimestamp: at(3, 1), win: true }),
			game({ gameEndTimestamp: at(3, 3), win: true }),
			game({ gameEndTimestamp: at(3, 2), win: false }),
		];
		expect(getLongestWinStreak(games)).toBe(2);
	});

	it('is 0 without a win', () => {
		expect(getLongestWinStreak([game({ win: false })])).toBe(0);
	});
});

describe('getPeakRank', () => {
	it('picks the highest rank reached and ignores unknown ones', () => {
		const games = [
			game({ tierAfter: 'GOLD', rankAfter: 'I', lpAfter: 90 }),
			game({ tierAfter: 'PLATINUM', rankAfter: 'IV', lpAfter: 10 }),
			game({ tierAfter: 'Unranked', rankAfter: '', lpAfter: 0 }),
			game(),
		];
		expect(getPeakRank(games)).toEqual({ tier: 'PLATINUM', rank: 'IV', leaguePoints: 10 });
	});

	it('compares apex tiers on their shared LP ladder', () => {
		const games = [
			game({ tierAfter: 'GRANDMASTER', rankAfter: 'I', lpAfter: 520 }),
			game({ tierAfter: 'MASTER', rankAfter: 'I', lpAfter: 540 }),
		];
		expect(getPeakRank(games)?.leaguePoints).toBe(540);
	});

	it('is undefined without any known rank', () => {
		expect(getPeakRank([game()])).toBeUndefined();
	});
});

describe('getStartAndEndRanks', () => {
	it('takes the rank before the first known game and after the last one', () => {
		const games = [
			game({ gameEndTimestamp: at(3, 3), tierBefore: 'GOLD', rankBefore: 'I', lpBefore: 80, tierAfter: 'PLATINUM', rankAfter: 'IV', lpAfter: 0 }),
			// Catch-up game: no rank, skipped.
			game({ gameEndTimestamp: at(3, 1) }),
			game({ gameEndTimestamp: at(3, 2), tierBefore: 'GOLD', rankBefore: 'I', lpBefore: 60, tierAfter: 'GOLD', rankAfter: 'I', lpAfter: 80 }),
			game({ gameEndTimestamp: at(3, 4) }),
		];
		expect(getStartAndEndRanks(games)).toEqual({
			startRank: { tier: 'GOLD', rank: 'I', leaguePoints: 60 },
			endRank: { tier: 'PLATINUM', rank: 'IV', leaguePoints: 0 },
		});
	});

	it('is empty without known ranks', () => {
		expect(getStartAndEndRanks([game()])).toEqual({ startRank: undefined, endRank: undefined });
	});
});

describe('getBestMonth', () => {
	it('sums the LP gains per month', () => {
		const games = [
			game({ gameEndTimestamp: at(1, 5), lpGain: 30 }),
			game({ gameEndTimestamp: at(1, 6), lpGain: -40 }),
			game({ gameEndTimestamp: at(2, 1), lpGain: 15 }),
			game({ gameEndTimestamp: at(2, 2), lpGain: null }),
		];
		expect(getBestMonth(games)).toEqual({ month: 2, lpGain: 15 });
	});
});

describe('getTopEntries', () => {
	it('ranks by games, then winrate, and keeps the top 3', () => {
		const games = [
			leagueGame({ championName: 'Ahri', win: true }),
			leagueGame({ championName: 'Ahri', win: false }),
			leagueGame({ championName: 'Zed', win: true }),
			leagueGame({ championName: 'Zed', win: true }),
			leagueGame({ championName: 'Lux', win: true }),
			leagueGame({ championName: 'Jinx', win: false }),
		];
		expect(getTopEntries(games, g => [g.championName])).toEqual([
			{ name: 'Zed', games: 2, winrate: 100 },
			{ name: 'Ahri', games: 2, winrate: 50 },
			{ name: 'Lux', games: 1, winrate: 100 },
		]);
	});
});

describe('splitTraits', () => {
	it('splits the stored list and drops empty entries', () => {
		expect(splitTraits('Bruiser, Sorcerer')).toEqual(['Bruiser', 'Sorcerer']);
		expect(splitTraits('')).toEqual([]);
		expect(splitTraits(null)).toEqual([]);
	});
});

describe('calculateLeagueStats', () => {
	it('aggregates the games of the period', () => {
		const stats = calculateLeagueStats([
			leagueGame({ win: true, lpGain: 25, teamRankPosition: 0 }),
			// Saved while the server was in French.
			leagueGame({ win: false, lpGain: -15, teamRankPosition: 1, championName: 'Zed' }),
		], 'en');

		expect(stats.totalGames).toBe(2);
		expect(stats.wins).toBe(1);
		expect(stats.winrate).toBe(50);
		expect(stats.totalLPGain).toBe(10);
		expect(stats.averageCSPerMin).toBeCloseTo(6);
		// (2 × 5 kills + 2 × 8 assists) / (2 × 2 deaths)
		expect(stats.kdaRatio).toBeCloseTo(6.5);
		expect(stats.averageTeamRank).toBe(0.5);
		expect(stats.averageTeamRankLabel).toBe('🥈 Solid');
		expect(stats.topChampions.map(c => c.name)).toEqual(['Ahri', 'Zed']);
	});
});

describe('calculateTFTStats', () => {
	it('counts first places and favorite traits', () => {
		const stats = calculateTFTStats([
			tftGame({ placement: 1, mainTraits: 'Bruiser' }),
			tftGame({ placement: 6, win: false, mainTraits: 'Bruiser, Sorcerer' }),
		]);

		expect(stats.firstPlaces).toBe(1);
		expect(stats.averagePlacement).toBe(3.5);
		expect(stats.topTraits[0]).toEqual({ name: 'Bruiser', games: 2, winrate: 50 });
	});
});

describe('getPeriodRange', () => {
	it('covers a whole month, end excluded', () => {
		expect(getPeriodRange({ kind: 'month', month: 12, year: 2025 })).toEqual({ start: new Date(2025, 11, 1), end: new Date(2026, 0, 1) });
	});

	it('covers a whole year, end excluded', () => {
		expect(getPeriodRange({ kind: 'year', year: 2025 })).toEqual({ start: new Date(2025, 0, 1), end: new Date(2026, 0, 1) });
	});
});

describe('getPreviousMonth', () => {
	it('wraps January to December of the previous year', () => {
		expect(getPreviousMonth(new Date(2026, 0, 1, 8))).toEqual({ month: 12, year: 2025 });
		expect(getPreviousMonth(new Date(2026, 4, 1, 8))).toEqual({ month: 4, year: 2026 });
	});
});
