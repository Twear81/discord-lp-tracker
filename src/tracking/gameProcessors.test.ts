import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDatabase, openDatabase, queryAll } from '../database/db';
import { applyMigrations } from '../database/migrations';
import { findAccountByPuuid, listTrackedAccounts, subscribe, unsubscribe } from '../database/accounts';
import { listServersByAccount, upsertServer } from '../database/servers';
import { getQueueRank } from '../database/ranks';
import { GameQueueType } from './GameQueueType';
import { clearAnnouncements, HOLD_MS, pendingAnnouncementCount } from './announcements';
import { leagueGameProcessor, processGameType, tftGameProcessor, type TrackedAccount } from './gameProcessors';
import type { PlayerLeagueGameInfo } from '../riot';
import * as riot from '../riot';
import * as gameResultMessage from './gameResultMessage';

vi.mock('../riot', () => ({
	getGameDetail: vi.fn(),
	getAccountByPUUID: vi.fn(async () => ({})),
	getRecentLeagueMatchIds: vi.fn(),
	getLeagueGameDetailForCurrentPlayer: vi.fn(),
	getPlayerRankInfo: vi.fn(),
	getRecentTFTMatchIds: vi.fn(),
	getTFTGameDetailForCurrentPlayer: vi.fn(),
	getTFTPlayerRankInfo: vi.fn(),
}));
vi.mock('./gameResultMessage', () => ({
	sendLeagueGameResultMessage: vi.fn(),
	sendLeagueGroupMessage: vi.fn(),
	sendTFTGameResultMessage: vi.fn(),
	sendTFTGroupMessage: vi.fn(),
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
		clearAnnouncements();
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

	it('AUDIT ignores a stale list after a newer game was committed', async () => {
		const cycle = async (ids: string[], lp: number) => {
			mockRiot(ids, ids.map(id => game(id)), [rankEntry(SOLO, lp)]);
			await processGameType(leagueGameProcessor, tracked(), false);
		};
		await cycle(['EUW1_2', 'EUW1_1'], 62);
		await cycle(['EUW1_3', 'EUW1_2', 'EUW1_1'], 81);
		await cycle(['EUW1_2', 'EUW1_1'], 81);
		expect({
			rows: queryAll('SELECT matchId FROM league_games').length,
			wins: getQueueRank(accountId, SOLO).dayWins,
			cursor: findAccountByPuuid('p1')?.lastLeagueMatchId,
			messages: announcedOn().length,
		}).toEqual({ rows: 2, wins: 2, cursor: 'EUW1_3', messages: 4 });
	});

	it('AUDIT does not credit the full LP change to a previous game on partial fetch', async () => {
		// The detail of EUW1_3 fails. The current rank already includes both matches.
		mockRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 81)]);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(queryAll('SELECT lpGain FROM league_games WHERE lpGain IS NOT NULL')).toEqual([]);
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_1');
		mockRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], [game('EUW1_2'), game('EUW1_3')], [rankEntry(SOLO, 81)]);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(queryAll('SELECT matchId, lpGain FROM league_games ORDER BY id')).toEqual([
			{ matchId: 'EUW1_2', lpGain: null }, { matchId: 'EUW1_3', lpGain: 41 },
		]);
	});

	it('AUDIT does not carry yesterday’s win past a missed daily reset', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 62)]);
		await processGameType(leagueGameProcessor, tracked(), false);
		vi.setSystemTime(NOW + 24 * 60 * 60 * 1000);
		const { initLastDayInfo } = await import('./tracking');
		await initLastDayInfo(false);
		expect(getQueueRank(accountId, SOLO).dayWins).toBe(0);
	});

	it('keeps current wins on same-day restart and catches up a full page beyond the baseline', async () => {
		const ids = Array.from({ length: 10 }, (_, index) => `EUW1_${11 - index}`);
		const end = (id: string) => NOW - (12 - Number(id.split('_')[1])) * 30 * 60_000;
		vi.mocked(riot.getGameDetail).mockImplementation(async id => ({ info: { gameEndTimestamp: end(id) } }) as never);
		mockRiot(ids, ids.map(id => game(id, { gameEndTimestamp: end(id) })), [rankEntry(SOLO, 90)]);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_11');
		expect(queryAll('SELECT * FROM league_games')).toHaveLength(10);
		const { initLastDayInfo } = await import('./tracking');
		await initLastDayInfo(false);
		expect(getQueueRank(accountId, SOLO).dayWins).toBe(10);
	});

	it('does not replay TFT games from an older response', async () => {
		upsertServer({ id: 'flex-on', channelId: 'c1', flexToggle: true, tftToggle: true, inhouseToggle: false, lang: 'fr' });
		const queueType = GameQueueType.RANKED_TFT;
		vi.mocked(riot.getTFTPlayerRankInfo).mockResolvedValue([rankEntry(queueType, 42)] as never);
		vi.mocked(riot.getTFTGameDetailForCurrentPlayer).mockResolvedValue({
			queueType, gameEndTimestamp: NOW - 30 * 60_000, gameDurationSeconds: 1800, littleLegendIconUrl: '',
			placement: 2, mainTraits: [], level: 8, roundEliminated: '5-6', playersEliminated: 1, totalDamageToPlayers: 120,
			goldLeft: 3, participantNumber: 1, traits: [], units: [], win: true, customMessage: undefined,
		});
		for (const ids of [['T1'], ['T2', 'T1'], ['T1']]) {
			vi.mocked(riot.getRecentTFTMatchIds).mockResolvedValue(ids);
			await processGameType(tftGameProcessor, tracked(), false);
		}
		expect(findAccountByPuuid('p1')?.lastTftMatchId).toBe('T2');
		expect(getQueueRank(accountId, queueType).dayWins).toBe(2);
		expect(gameResultMessage.sendTFTGameResultMessage).toHaveBeenCalledTimes(2);
	});

	it('saves a new game once and announces it on every server', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 62)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_2');
		expect(getQueueRank(accountId, SOLO)).toMatchObject({ currentLP: 62, oldLP: 40, dayWins: 1, dayLosses: 0 });
		expect(queryAll('SELECT matchId, lpGain FROM league_games')).toEqual([{ matchId: 'EUW1_2', lpGain: 22 }]);
		expect(announcedOn().sort()).toEqual(['flex-off', 'flex-on']);
		expect(vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls[0][3]).toEqual({ rank: { tier: 'GOLD', rank: 'II', leaguePoints: 62 }, previousRank: { tier: 'GOLD', rank: 'II', leaguePoints: 40 }, lpChange: 22 });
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
		expect(vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls[0][3]).toEqual({ rank: null, previousRank: null, lpChange: null });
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

	it('retries only the failed channel without touching daily counters', async () => {
		mockRiot(['EUW1_2', 'EUW1_1'], [game('EUW1_2')], [rankEntry(SOLO, 62)]);
		vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mockRejectedValueOnce(new Error('temporary'));
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(pendingAnnouncementCount()).toBe(1);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(announcedOn()).toHaveLength(3);
		expect(announcedOn()[2]).toBe(announcedOn()[0]);
		expect(getQueueRank(accountId, SOLO).dayWins).toBe(1);
		expect(pendingAnnouncementCount()).toBe(0);
	});

	it('retries from the failed match on the next cycle', async () => {
		mockRiot(['EUW1_3', 'EUW1_2', 'EUW1_1'], [game('EUW1_3')], [rankEntry(SOLO, 62)]);

		await processGameType(leagueGameProcessor, tracked(), false);

		// EUW1_2 failed to load: nothing after it is processed.
		expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_1');
		expect(queryAll('SELECT * FROM league_games')).toEqual([]);
	});
});

describe('grouped announcements', () => {
	const rankOf = new Map<string, number>();

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(NOW);
		vi.clearAllMocks();
		clearAnnouncements();
		rankOf.clear();
		applyMigrations(openDatabase(':memory:'));
		upsertServer({ id: 's1', channelId: 'c1', flexToggle: false, tftToggle: false, inhouseToggle: false, lang: 'fr' });
		upsertServer({ id: 's2', channelId: 'c2', flexToggle: false, tftToggle: false, inhouseToggle: false, lang: 'fr' });
		const ranks = new Map([[SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 40 }]]);
		for (const name of ['p1', 'p2']) {
			const account = subscribe('s1', { puuid: name, tftPuuid: `tft-${name}`, region: 'EUW', gameName: name, tagLine: 'EUW', lastLeagueMatchId: 'EUW1_1', lastTftMatchId: null }, ranks).account;
			rankOf.set(name, 40);
			if (name === 'p1') subscribe('s2', { puuid: 'p1', tftPuuid: 'tft-p1', region: 'EUW', gameName: 'p1', tagLine: 'EUW', lastLeagueMatchId: 'EUW1_1', lastTftMatchId: null }, new Map());
			void account;
		}
		vi.mocked(riot.getRecentLeagueMatchIds).mockResolvedValue(['EUW1_2', 'EUW1_1']);
		vi.mocked(riot.getLeagueGameDetailForCurrentPlayer).mockImplementation(async (puuid, matchId) => game(matchId, { gameEndTimestamp: NOW - 5 * 60 * 1000, participantNumber: puuid === 'p1' ? 1 : 2 }));
		vi.mocked(riot.getPlayerRankInfo).mockImplementation(async puuid => [rankEntry(SOLO, rankOf.get(puuid) ?? 40)] as never);
	});

	afterEach(() => {
		closeDatabase();
		vi.useRealTimers();
	});

	const singles = () => vi.mocked(gameResultMessage.sendLeagueGameResultMessage).mock.calls;
	const groups = () => vi.mocked(gameResultMessage.sendLeagueGroupMessage).mock.calls;

	it('sends one message for two tracked players of the same game, and a plain one on a server that only follows one of them', async () => {
		rankOf.set('p1', 62);
		rankOf.set('p2', 20);

		await processGameType(leagueGameProcessor, tracked(), false);

		expect(groups()).toHaveLength(1);
		expect(groups()[0][1].map(entry => entry.account.puuid).sort()).toEqual(['p1', 'p2']);
		expect(groups()[0][2]).toBe('EUW1_2');
		// s2 follows p1 only: its own, single message.
		expect(singles().map(([channel]) => (channel as unknown as { serverId: string }).serverId)).toEqual(['s2']);
		expect(pendingAnnouncementCount()).toBe(0);
	});

	it('holds a player\'s message while a teammate waits for Riot, then groups them', async () => {
		rankOf.set('p1', 62); // p2 still shows 40: not updated yet

		await processGameType(leagueGameProcessor, tracked(), false);
		expect(groups()).toHaveLength(0);
		expect(singles().map(([channel]) => (channel as unknown as { serverId: string }).serverId)).toEqual(['s2']);
		expect(pendingAnnouncementCount()).toBe(1);

		rankOf.set('p2', 20);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(groups()).toHaveLength(1);
		expect(groups()[0][1].map(entry => entry.account.puuid).sort()).toEqual(['p1', 'p2']);
		expect(pendingAnnouncementCount()).toBe(0);
	});

	it('omits a player who unsubscribed while their teammate was pending', async () => {
		rankOf.set('p1', 62);
		await processGameType(leagueGameProcessor, tracked(), false);
		unsubscribe('s1', findAccountByPuuid('p1')!.id);
		rankOf.set('p2', 20);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(groups()).toHaveLength(0);
		expect(singles().map(([, account]) => account.puuid)).toEqual(['p1', 'p2']);
	});

	it('never holds a message longer than HOLD_MS', async () => {
		rankOf.set('p1', 62);

		await processGameType(leagueGameProcessor, tracked(), false);
		expect(pendingAnnouncementCount()).toBe(1);

		vi.setSystemTime(NOW + HOLD_MS + 1000);
		await processGameType(leagueGameProcessor, tracked(), false);
		expect(groups()).toHaveLength(0);
		expect(singles().map(([, account]) => account.puuid)).toContain('p1');
		expect(pendingAnnouncementCount()).toBe(0);
	});
});
