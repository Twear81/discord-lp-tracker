import { describe, expect, it } from 'vitest';
import type { Account, QueueRank } from '../database/types';
import { GameQueueType } from './GameQueueType';
import { buildLeaderboard, buildProfile, clampPage, lpChartSegments, pageCount } from './leaderboardData';
import type { RecapLeagueGame } from './recapStats';

const SOLO = GameQueueType.RANKED_SOLO_5x5;
const account = (id: number, gameName: string): Account => ({ id, puuid: `p${id}`, tftPuuid: `t${id}`, region: 'EUW', gameName, tagLine: 'EUW', lastLeagueMatchId: null, lastTftMatchId: null });
const alice = account(1, 'Alice');
const bob = account(2, 'Bob');

const queueRank = (accountId: number, tier: string | null, rank: string | null, lp: number | null): QueueRank => ({
	accountId, queueType: SOLO, currentTier: tier, currentRank: rank, currentLP: lp,
	oldTier: null, oldRank: null, oldLP: null, dayWins: 0, dayLosses: 0, dayStartTier: null, dayStartRank: null, dayStartLP: null, dayStartAt: null,
});

let counter = 0;
const game = (overrides: Partial<RecapLeagueGame & { queueType: string }> = {}): RecapLeagueGame & { queueType: string } => ({
	matchId: `EUW1_${++counter}`, queueType: SOLO, gameEndTimestamp: 1_000_000 + counter * 3_600_000, gameDurationSeconds: 1800, win: true, lpGain: 20,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	kills: 6, deaths: 3, assists: 9, totalCS: 210, scoreRating: 7, teamRankPosition: 1, championName: 'Ahri',
	...overrides,
});
const ranked = (before: [string, string, number] | null, after: [string, string, number], overrides = {}) => game({
	tierBefore: before?.[0] ?? null, rankBefore: before?.[1] ?? null, lpBefore: before?.[2] ?? null,
	tierAfter: after[0], rankAfter: after[1], lpAfter: after[2], ...overrides,
});

describe('buildLeaderboard', () => {
	it('ranks the players best first, with their progression over the window', () => {
		const entries = buildLeaderboard([alice, bob], [queueRank(1, 'GOLD', 'II', 10), queueRank(2, 'PLATINUM', 'IV', 0)], new Map([
			[1, [game({ lpGain: 30 }), game({ lpGain: -10, win: false }), game({ queueType: GameQueueType.RANKED_FLEX_SR, lpGain: 99 })]],
		]), SOLO);
		expect(entries.map(entry => [entry.account.gameName, entry.lpChange, entry.wins, entry.losses])).toEqual([['Bob', null, 0, 0], ['Alice', 20, 1, 1]]);
	});

	it('leaves out unranked players and accounts the server no longer follows', () => {
		const entries = buildLeaderboard([alice], [queueRank(1, null, null, null), queueRank(2, 'GOLD', 'I', 0)], new Map(), SOLO);
		expect(entries).toEqual([]);
	});

	it('has no progression when no game knows its LP', () => {
		const [entry] = buildLeaderboard([alice], [queueRank(1, 'GOLD', 'II', 10)], new Map([[1, [game({ lpGain: null })]]]), SOLO);
		expect(entry.lpChange).toBeNull();
		expect(entry.wins).toBe(1);
	});
});

describe('pagination', () => {
	it('counts and clamps pages', () => {
		expect([0, 1, 10, 11, 25].map(total => pageCount(total))).toEqual([1, 1, 1, 2, 3]);
		expect(clampPage(5, 25)).toBe(2);
		expect(clampPage(-3, 25)).toBe(0);
		expect(clampPage(NaN, 25)).toBe(0);
	});
});

describe('lpChartSegments', () => {
	it('links the games whose rank before is the rank after the previous one', () => {
		const segments = lpChartSegments([
			ranked(['GOLD', 'II', 10], ['GOLD', 'II', 30]),
			ranked(['GOLD', 'II', 30], ['GOLD', 'II', 50]),
		]);
		expect(segments).toHaveLength(1);
		expect(segments[0].map(point => point.value)).toEqual([1410, 1430, 1450]);
	});

	it('cuts the line where the ranks do not match (reset, untracked games)', () => {
		const segments = lpChartSegments([
			ranked(['GOLD', 'II', 10], ['GOLD', 'II', 30]),
			ranked(['GOLD', 'III', 90], ['GOLD', 'II', 20]),
		]);
		expect(segments).toHaveLength(2);
	});

	it('cuts it at a game with no known rank, and draws a game without a rank before from its end only', () => {
		const segments = lpChartSegments([
			ranked(null, ['GOLD', 'II', 30]),
			game(),
			ranked(['GOLD', 'II', 30], ['GOLD', 'II', 40]),
		]);
		expect(segments.map(segment => segment.length)).toEqual([1, 2]);
	});

	it('draws nothing without a single known rank', () => {
		expect(lpChartSegments([game(), game()])).toEqual([]);
	});
});

describe('buildProfile', () => {
	it('sums up the window: balance, best rank, favorite champion, average KDA', () => {
		const games = [
			ranked(['GOLD', 'II', 10], ['GOLD', 'I', 90], { championName: 'Ahri' }),
			ranked(['GOLD', 'I', 90], ['PLATINUM', 'IV', 5], { championName: 'Ahri' }),
			ranked(['PLATINUM', 'IV', 5], ['GOLD', 'I', 80], { championName: 'Zed', win: false, lpGain: -25 }),
		];
		const profile = buildProfile(alice, SOLO, queueRank(1, 'GOLD', 'I', 80), games, 'fr');
		expect(profile).toMatchObject({ lpChange: 15, totalGames: 3, wins: 2, losses: 1, rank: { tier: 'GOLD', rank: 'I', leaguePoints: 80 } });
		expect(profile.bestRank).toEqual({ tier: 'PLATINUM', rank: 'IV', leaguePoints: 5 });
		expect(profile.favorite?.name).toBe('Ahri');
		expect(profile.league?.kdaRatio).toBeCloseTo(5);
		expect(profile.segments).toHaveLength(1);
	});

	it('has an empty profile without games', () => {
		const profile = buildProfile(alice, SOLO, queueRank(1, 'GOLD', 'I', 80), [], 'fr');
		expect(profile).toMatchObject({ totalGames: 0, lpChange: null, segments: [] });
		expect(profile.favorite).toBeUndefined();
	});
});
