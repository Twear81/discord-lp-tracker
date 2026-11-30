import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDatabase, openDatabase, queryAll } from '../database/db';
import { applyMigrations } from '../database/migrations';
import { findAccountByPuuid, listTrackedAccounts, subscribe } from '../database/accounts';
import { listServersByAccount, upsertServer } from '../database/servers';
import { getQueueRank } from '../database/ranks';
import { GameQueueType } from './GameQueueType';
import { leagueGameProcessor, processGameType, type TrackedAccount } from './gameProcessors';
import type { PlayerLeagueGameInfo } from '../riot';
import * as riot from '../riot';
import * as gameResultMessage from './gameResultMessage';

vi.mock('../riot', () => ({
	getRecentLeagueMatchIds: vi.fn(),
	getLeagueGameDetailForCurrentPlayer: vi.fn(),
	getPlayerRankInfo: vi.fn(),
	getRecentTFTMatchIds: vi.fn(),
	getTFTGameDetailForCurrentPlayer: vi.fn(),
	getTFTPlayerRankInfo: vi.fn(),
}));
vi.mock('./gameResultMessage', () => ({
	sendLeagueGameResultMessage: vi.fn(),
	sendTFTGameResultMessage: vi.fn(),
}));
vi.mock('./channels', () => ({
	fetchOutputChannel: vi.fn(async (server: { id: string }) => ({ serverId: server.id })),
}));

const SOLO = GameQueueType.RANKED_SOLO_5x5;
const FLEX = GameQueueType.RANKED_FLEX_SR;
const NOW = Date.UTC(2026, 10, 29, 12, 0);

const game = (matchId: string, overrides: Partial<PlayerLeagueGameInfo> = {}): PlayerLeagueGameInfo => ({
	matchId,
	gameEndTimestamp: NOW - 30 * 60 * 1000,
	gameDurationSeconds: 30 * 60,
	totalCS: 200, assists: 5, deaths: 3, kills: 7, damage: 25_000, visionScore: 20, pings: 10,
	scoreRating: 7.5, teamRankPosition: 0, championId: 103, championName: 'Ahri', participantNumber: 1,
	win: true,
	queueType: SOLO,
	customMessage: undefined,
	...overrides,
});

const rankEntry = (queueType: GameQueueType, leaguePoints: number) => ({ queueType, tier: 'GOLD', rank: 'II', leaguePoints });

const mockRiot = (matchIds: string[], games: PlayerLeagueGameInfo[], ranks: ReturnType<typeof rankEntry>[]) => {
	vi.mocked(riot.getRecentLeagueMatchIds).mockResolvedValue(matchIds);
	vi.mocked(riot.getLeagueGameDetailForCurrentPlayer).mockImplementation(async (_puuid, matchId) => {
		const found = games.find(g => g.matchId === matchId);
		if (!found) throw new Error(`unknown match ${matchId}`);
		return found;
	});
	vi.mocked(riot.getPlayerRankInfo).mockResolvedValue(ranks as never);
};

const tracked = (): TrackedAccount[] => {
	const servers = listServersByAccount();
	return listTrackedAccounts().map(account => ({ account, servers: servers.get(account.id) ?? [] }));
};

const announcedOn = () => vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls.map(([channel]) => (channel as unknown as { serverId: string }).serverId);

describe('processGameType (League)', () => {
	let accountId: number;

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(NOW);
		vi.clearAllMocks();
		applyMigrations(openDatabase(':memory:'));
		upsertServer({ id: 'flex-on', channelId: 'c1', flexToggle: true, tftToggle: false, inhouseToggle: true, lang: 'fr' });
		upsertServer({ id: 'flex-off', channelId: 'c2', flexToggle: false, tftToggle: false, inhouseToggle: false, lang: 'en' });
		const ranks = new Map([[SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 40 }], [FLEX, { tier: 'GOLD', rank: 'II', leaguePoints: 10 }]]);
		const newAccount = { puuid: 'p1', tftPuuid: 'tft-p1', region: 'EUW', gameName: 'Player', tagLine: 'EUW', lastLeagueMatchId: 'EUW1_1', lastTftMatchId: null };
		accountId = subscribe('flex-on', newAccount, ranks).account.id;
		subscribe('flex-off', newAccount, new Map());
	});

	afterEach(() => {
		closeDatabase();
		vi.useRealTimers();
	});

	it('saves a new game once and announces it on every server', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 62)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_2');
		expect(getQueueRank(accountId, SOLO)).toMatchObject({ currentLP: 62, oldLP: 40, dayWins: 1, dayLosses: 0 });
		expect(queryAll('SELECT matchId, lpGain FROM league_games')).toEqual([{ matchId: 'EUW1_2', lpGain: 22 }]);
		expect(announcedOn().sort()).toEqual(['flex-off', 'flex-on']);
		expect(vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls[0][3]).toEqual({ rank: { tier: 'GOLD', rank: 'II', leaguePoints: 62 }, lpChange: 22 });
		// Riot is asked once for the account, not once per server.
		expect(riot.getRecentLeagueMatchIds).toHaveBeenCalledTimes(1);
	});

	it('announces a Flex game only where Flex is enabled, but saves it', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2', { queueType: FLEX })], [rankEntry(FLEX, 30)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(announcedOn()).toEqual(['flex-on']);
		expect(queryAll('SELECT matchId, queueType FROM league_games')).toEqual([{ matchId: 'EUW1_2', queueType: FLEX }]);
	});

	it('waits while Riot still returns the rank from before the game', async () => {
		// Ended 5 min ago: within RANK_UPDATE_GRACE_MS.
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2', { gameEndTimestamp: NOW - 5 * 60 * 1000 })], [rankEntry(SOLO, 40)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_1');
		expect(getQueueRank(accountId, SOLO)).toMatchObject({ currentLP: 40, dayWins: 0 });
		expect(queryAll('SELECT * FROM league_games')).toEqual([]);
		expect(announcedOn()).toEqual([]);
	});

	it('catches up older games of the same queue without LP, then announces the latest', async () => {
		mockRiot(['EUW1_4', 'EUW1_3', 'EUW1_2', 'EUW1_1'], [
			game('EUW1_2', { win: false }),
			game('EUW1_3', { gameDurationSeconds: 3 * 60 }), // remake
			game('EUW1_4'),
		], [rankEntry(SOLO, 55)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(queryAll('SELECT matchId, lpGain FROM league_games ORDER BY matchId')).toEqual([
			{ matchId: 'EUW1_2', lpGain: null },
			{ matchId: 'EUW1_4', lpGain: 15 },
		]);
		expect(getQueueRank(accountId, SOLO)).toMatchObject({ dayWins: 1, dayLosses: 1, currentLP: 55 });
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_4');
		expect(announcedOn()).toHaveLength(2);
	});

	it('saves an inhouse without asking Riot for a rank, announced only where inhouses are on', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2', { queueType: GameQueueType.INHOUSE, win: false })], [rankEntry(SOLO, 40)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(riot.getPlayerRankInfo).not.toHaveBeenCalled();
		expect(queryAll('SELECT matchId, queueType, lpGain FROM league_games')).toEqual([{ matchId: 'EUW1_2', queueType: GameQueueType.INHOUSE, lpGain: null }]);
		expect(getQueueRank(accountId, GameQueueType.INHOUSE)).toMatchObject({ dayWins: 0, dayLosses: 1, currentTier: null });
		expect(announcedOn()).toEqual(['flex-on']);
		expect(vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls[0][3]).toEqual({ rank: null, lpChange: null });
	});

	it('stays silent on the first run', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 40)]);

		await processGameType(leagueGameProcessor, tracked(), true);

		// No waiting for Riot either: the game is processed at once.
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_2');
		expect(announcedOn()).toEqual([]);
	});

	it('saves but does not announce a game that ended long ago', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2', { gameEndTimestamp: NOW - 5 * 60 * 60 * 1000 })], [rankEntry(SOLO, 40)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(queryAll('SELECT matchId FROM league_games')).toEqual([{ matchId: 'EUW1_2' }]);
		expect(announcedOn()).toEqual([]);
	});

	it('keeps the other servers notified when one fails', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 62)]);
		vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mockRejectedValueOnce(new Error('Missing Access'));

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(announcedOn()).toHaveLength(2);
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_2');
	});

	it('retries from the failed match on the next cycle', async () => {
		mockRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], [game('EUW1_3')], [rankEntry(SOLO, 62)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		// EUW1_2 failed to load: nothing after it is processed.
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_1');
		expect(queryAll('SELECT * FROM league_games')).toEqual([]);
	});
});
