import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDatabase, openDatabase, queryAll, queryOne } from './db';
import { applyMigrations, getSchemaVersion, LATEST_VERSION } from './migrations';
import { countAccountsOfServer, findAccountByPuuid, listAccountsOfServer, listTrackedAccounts, type NewAccount, setLastMatchId, subscribe, unsubscribe } from './accounts';
import { deleteServer, getServer, listServersByAccount, updateServerSettings, upsertServer } from './servers';
import { applyNewRank, getQueueRank, initializeRank, listQueueRanksOfServer, recordDailyResult, resetDailyStats, setDayStartSnapshot } from './ranks';
import { deleteGamesBefore, listLeagueGamesInRange, saveLeagueGame, saveTFTGame } from './games';
import { GameQueueType } from '../tracking/GameQueueType';
import { ErrorTypes } from '../error/error';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';

const SOLO = GameQueueType.RANKED_SOLO_5x5;

const newAccount = (puuid: string, overrides: Partial<NewAccount> = {}): NewAccount => ({
	puuid,
	tftPuuid: `tft-${puuid}`,
	region: 'EUW',
	gameName: puuid,
	tagLine: 'EUW',
	lastLeagueMatchId: 'EUW1_100',
	lastTftMatchId: 'EUW1_200',
	...overrides,
});

const server = (id: string, overrides: Partial<Parameters<typeof upsertServer>[0]> = {}) =>
	upsertServer({ id, channelId: `channel-${id}`, flexToggle: true, tftToggle: true, inhouseToggle: false, lang: 'fr', ...overrides });

const leagueGame = (overrides: Partial<PlayerLeagueGameInfo> = {}): PlayerLeagueGameInfo => ({
	matchId: 'EUW1_1',
	gameEndTimestamp: Date.UTC(2026, 5, 15),
	gameDurationSeconds: 30 * 60,
	totalCS: 200,
	assists: 5,
	deaths: 3,
	kills: 7,
	damage: 25_000,
	visionScore: 20,
	pings: 10,
	scoreRating: 7.5,
	teamRankPosition: 1,
	championId: 103,
	championName: 'Ahri',
	participantNumber: 1,
	win: true,
	queueType: SOLO,
	customMessage: undefined,
	...overrides,
});

const tftGame = (overrides: Partial<PlayerTFTGameInfo> = {}): PlayerTFTGameInfo => ({
	gameEndTimestamp: Date.UTC(2026, 5, 15),
	gameDurationSeconds: 2154.33,
	littleLegendIconUrl: '',
	placement: 2,
	mainTraits: ['Bruiser', 'Sorcerer'],
	level: 8,
	roundEliminated: '5-6',
	playersEliminated: 1,
	totalDamageToPlayers: 120,
	goldLeft: 3,
	participantNumber: 1,
	traits: [],
	units: [],
	win: true,
	queueType: GameQueueType.RANKED_TFT,
	customMessage: undefined,
	...overrides,
});

describe('database', () => {
	beforeEach(() => {
		applyMigrations(openDatabase(':memory:'));
	});
	afterEach(() => {
		closeDatabase();
	});

	it('refuses the second addition when two prechecks saw one free slot', () => {
		server('limit');
		for (let i = 0; i < 30; i++) subscribe('limit', newAccount(String(i)), new Map());
		expect(() => subscribe('limit', newAccount('overflow'), new Map())).toThrow();
		expect(countAccountsOfServer('limit')).toBe(30);
		expect(findAccountByPuuid('overflow')).toBeUndefined();
	});

	describe('migrations', () => {
		it('brings a new database to the latest version and is idempotent', () => {
			expect(getSchemaVersion(getDatabase())).toBe(LATEST_VERSION);
			expect(applyMigrations(getDatabase())).toEqual([]);
		});

		it('refuses a database newer than the build', () => {
			getDatabase().exec(`PRAGMA user_version = ${LATEST_VERSION + 1}`);
			expect(() => applyMigrations(getDatabase())).toThrow(/newer than this build/);
		});
	});

	describe('servers', () => {
		it('upserts, reads and updates the settings', () => {
			server('g1', { flexToggle: false });
			expect(getServer('g1')).toEqual({ id: 'g1', channelId: 'channel-g1', flexToggle: false, tftToggle: true, inhouseToggle: false, lang: 'fr' });

			updateServerSettings('g1', { lang: 'en' });
			updateServerSettings('g1', { flexToggle: true });
			updateServerSettings('g1', { inhouseToggle: true });
			expect(getServer('g1')).toMatchObject({ flexToggle: true, tftToggle: true, inhouseToggle: true, lang: 'en' });

			server('g1', { channelId: 'other' });
			expect(getServer('g1').channelId).toBe('other');
		});

		it('reports a server that was never initialized', () => {
			expect(() => getServer('nope')).toThrow(expect.objectContaining({ type: ErrorTypes.SERVER_NOT_INITIALIZE }));
			expect(() => updateServerSettings('nope', { lang: 'en' })).toThrow(expect.objectContaining({ type: ErrorTypes.SERVER_NOT_INITIALIZE }));
		});
	});

	describe('subscriptions', () => {
		it('shares one account between the servers following it', () => {
			server('g1');
			server('g2');
			const first = subscribe('g1', newAccount('p1'), new Map([[SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 40 }]]));
			// Another server adds the same Riot account later: the tracking
			// state (last match ids, ranks) stays the first one.
			const second = subscribe('g2', newAccount('p1', { lastLeagueMatchId: 'EUW1_999' }), new Map());

			expect(first.created).toBe(true);
			expect(second).toEqual({ account: first.account, created: false });
			expect(listTrackedAccounts()).toHaveLength(1);
			expect(findAccountByPuuid('p1')?.lastLeagueMatchId).toBe('EUW1_100');
			expect(listServersByAccount().get(first.account.id)?.map(s => s.id)).toEqual(['g1', 'g2']);
			expect(getQueueRank(first.account.id, SOLO)).toMatchObject({ currentTier: 'GOLD', dayStartTier: 'GOLD', dayWins: 0 });
		});

		it('refuses a duplicate subscription', () => {
			server('g1');
			subscribe('g1', newAccount('p1'), new Map());
			expect(() => subscribe('g1', newAccount('p1'), new Map())).toThrow(expect.objectContaining({ type: ErrorTypes.DATABASE_ALREADY_INSIDE }));
			expect(countAccountsOfServer('g1')).toBe(1);
		});

		it('deletes an account (and its games) only when no server follows it anymore', () => {
			server('g1');
			server('g2');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			subscribe('g2', newAccount('p1'), new Map());
			saveLeagueGame(account.id, 'EUW1_1', leagueGame(), null, null);

			unsubscribe('g1', account.id);
			expect(listAccountsOfServer('g1')).toEqual([]);
			expect(findAccountByPuuid('p1')).toBeDefined();

			deleteServer('g2');
			expect(findAccountByPuuid('p1')).toBeUndefined();
			expect(queryOne<{ n: number }>('SELECT count(*) AS n FROM league_games')!.n).toBe(0);
		});

		it('reports an unknown subscription', () => {
			server('g1');
			expect(() => unsubscribe('g1', 42)).toThrow(expect.objectContaining({ type: ErrorTypes.PLAYER_NOT_FOUND }));
		});

		it('moves the last match id per game', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			setLastMatchId(account.id, 'tft', 'EUW1_300');
			expect(findAccountByPuuid('p1')).toMatchObject({ lastLeagueMatchId: 'EUW1_100', lastTftMatchId: 'EUW1_300' });
		});
	});

	describe('queue ranks', () => {
		it('reads an empty row for a queue never written', () => {
			expect(getQueueRank(7, SOLO)).toMatchObject({ accountId: 7, queueType: SOLO, currentTier: null, dayWins: 0, dayLosses: 0 });
		});

		it('counts the daily results and keeps the previous rank as old', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			initializeRank(account.id, SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 40 }, 1);

			recordDailyResult(account.id, SOLO, true);
			recordDailyResult(account.id, SOLO, false);
			recordDailyResult(account.id, SOLO, true);
			applyNewRank(account.id, SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 62 });

			expect(getQueueRank(account.id, SOLO)).toMatchObject({
				dayWins: 2, dayLosses: 1,
				oldTier: 'GOLD', oldRank: 'II', oldLP: 40,
				currentTier: 'GOLD', currentRank: 'II', currentLP: 62,
				dayStartLP: 40,
			});
			expect(listQueueRanksOfServer('g1', SOLO)).toHaveLength(1);
		});

		it('resets the daily stats without touching the rank', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			applyNewRank(account.id, SOLO, { tier: 'GOLD', rank: 'II', leaguePoints: 62 });
			recordDailyResult(account.id, SOLO, true);
			setDayStartSnapshot(account.id, SOLO, { tier: 'GOLD', rank: 'III', leaguePoints: 90 }, 5);

			resetDailyStats();
			expect(getQueueRank(account.id, SOLO)).toMatchObject({
				dayWins: 0, dayLosses: 0, dayStartTier: null, dayStartAt: null, currentLP: 62,
			});
		});
	});

	describe('games', () => {
		it('saves a game once and reads it back typed', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			const snapshot = { currentTier: 'GOLD', currentRank: 'II', currentLP: 62, oldTier: 'GOLD', oldRank: 'II', oldLP: 40 };

			expect(saveLeagueGame(account.id, 'EUW1_1', leagueGame(), snapshot, 22)).toBe(true);
			expect(saveLeagueGame(account.id, 'EUW1_1', leagueGame(), snapshot, 22)).toBe(false);

			const games = listLeagueGamesInRange([account.id], new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 6, 1))).get(account.id);
			expect(games).toHaveLength(1);
			expect(games![0]).toMatchObject({ win: true, lpGain: 22, lpBefore: 40, lpAfter: 62, teamRankPosition: 1, championName: 'Ahri' });
		});

		it('keeps a fractional TFT duration', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			saveTFTGame(account.id, 'EUW1_2', tftGame(), null, null);
			expect(queryOne('SELECT gameDurationSeconds, mainTraits, win FROM tft_games')).toEqual({ gameDurationSeconds: 2154.33, mainTraits: 'Bruiser, Sorcerer', win: 1 });
		});

		it('leaves remakes and games outside the range out of the recaps', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			saveLeagueGame(account.id, 'EUW1_1', leagueGame(), null, null);
			saveLeagueGame(account.id, 'EUW1_2', leagueGame({ gameDurationSeconds: 4 * 60 }), null, null);
			saveLeagueGame(account.id, 'EUW1_3', leagueGame({ gameEndTimestamp: Date.UTC(2026, 6, 2) }), null, null);

			const games = listLeagueGamesInRange([account.id], new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 6, 1)));
			expect(games.get(account.id)?.map(game => game.matchId)).toEqual(['EUW1_1']);
			expect(listLeagueGamesInRange([], new Date(0), new Date()).size).toBe(0);
		});

		it('purges the games older than the cutoff', () => {
			server('g1');
			const { account } = subscribe('g1', newAccount('p1'), new Map());
			saveLeagueGame(account.id, 'EUW1_1', leagueGame({ gameEndTimestamp: Date.UTC(2024, 0, 1) }), null, null);
			saveLeagueGame(account.id, 'EUW1_2', leagueGame(), null, null);
			saveTFTGame(account.id, 'EUW1_3', tftGame({ gameEndTimestamp: Date.UTC(2024, 0, 1) }), null, null);

			expect(deleteGamesBefore(new Date(Date.UTC(2025, 0, 1)))).toEqual({ league: 1, tft: 1 });
			expect(queryAll<{ matchId: string }>('SELECT matchId FROM league_games').map(row => row.matchId)).toEqual(['EUW1_2']);
		});
	});
});

describe('legacy import', () => {
	afterEach(() => {
		closeDatabase();
	});

	// Minimal Sequelize-era schema (only the columns the import reads).
	const createLegacyDatabase = () => {
		const db = openDatabase(':memory:');
		db.exec(`
			CREATE TABLE Servers (id INTEGER PRIMARY KEY, serverid TEXT, channelid TEXT, flextoggle INTEGER, tfttoggle INTEGER, tftdoubletoggle INTEGER, lang TEXT, createdAt TEXT, updatedAt TEXT);
			CREATE TABLE Players (id INTEGER PRIMARY KEY, puuid TEXT, tftpuuid TEXT, serverid TEXT, gameName TEXT, tagLine TEXT, region TEXT, lastGameID TEXT, lastTFTGameID TEXT, createdAt TEXT, updatedAt TEXT);
			CREATE TABLE SoloQs (id INTEGER PRIMARY KEY, playerId INTEGER REFERENCES Players (id) ON DELETE CASCADE, puuid TEXT, currentRank TEXT, currentTier TEXT, currentLP INTEGER, oldRank TEXT, oldTier TEXT, oldLP INTEGER,
				lastDayWin INTEGER, lastDayLose INTEGER, lastDayRank TEXT, lastDayTier TEXT, lastDayLP INTEGER, lastDayDate TEXT, createdAt TEXT, updatedAt TEXT);
			CREATE TABLE LeagueGames (id INTEGER PRIMARY KEY, playerId INTEGER REFERENCES Players (id) ON DELETE CASCADE, matchId TEXT, gameEndTimestamp INTEGER, gameDurationSeconds INTEGER, win INTEGER,
				kills INTEGER, deaths INTEGER, assists INTEGER, totalCS INTEGER, damage INTEGER, visionScore INTEGER, pings INTEGER, scoreRating REAL, teamRank TEXT, championName TEXT, championId INTEGER,
				queueType TEXT, lpGain INTEGER, rankBefore TEXT, tierBefore TEXT, lpBefore INTEGER, rankAfter TEXT, tierAfter TEXT, lpAfter INTEGER, createdAt TEXT, updatedAt TEXT);

			INSERT INTO Servers VALUES (1, 'g1', 'c1', 1, 0, 0, 'fr', '2025-04-27 15:43:46.266 +00:00', '2025-04-27 15:43:46.266 +00:00');
			INSERT INTO Servers VALUES (2, 'g2', 'c2', 0, 1, 0, 'en', '2025-05-01 10:00:00.000 +00:00', '2025-05-01 10:00:00.000 +00:00');
			-- The same Riot account on both servers, plus one player of g2 only.
			INSERT INTO Players VALUES (1, 'p1', 'tft-p1', 'g1', 'Old', 'EUW', 'EUW', 'EUW1_500', 'EUW1_10', '2025-04-27 15:43:46.266 +00:00', '2026-01-01 00:00:00.000 +00:00');
			INSERT INTO Players VALUES (2, 'p1', 'tft-p1', 'g2', 'New', 'EUW', 'EUW', 'EUW1_700', 'EUW1_5', '2025-05-01 10:00:00.000 +00:00', '2026-02-01 00:00:00.000 +00:00');
			INSERT INTO Players VALUES (3, 'p2', 'tft-p2', 'g2', 'Solo', 'EUW', 'EUW', NULL, NULL, '2025-05-01 10:00:00.000 +00:00', '2025-05-01 10:00:00.000 +00:00');
			INSERT INTO SoloQs VALUES (1, 1, 'p1', 'II', 'GOLD', 10, NULL, NULL, NULL, NULL, NULL, 'II', 'GOLD', 10, '2026-01-01 06:33:00.000 +00:00', '', '2026-01-01 00:00:00.000 +00:00');
			INSERT INTO SoloQs VALUES (2, 2, 'p1', 'I', 'GOLD', 55, 'II', 'GOLD', 90, 2, 1, 'II', 'GOLD', 80, '2026-02-01 06:33:00.000 +00:00', '', '2026-02-01 00:00:00.000 +00:00');
			-- The same game saved once per server.
			INSERT INTO LeagueGames VALUES (1, 1, 'EUW1_700', 1767225600000, 1800, 1, 7, 3, 5, 200, 25000, 20, 10, 7.5, '🥈 Solide', 'Ahri', 103, 'RANKED_SOLO_5x5', 22, 'II', 'GOLD', 90, 'I', 'GOLD', 12, '', '');
			INSERT INTO LeagueGames VALUES (2, 2, 'EUW1_700', 1767225600000, 1800, 1, 7, 3, 5, 200, 25000, 20, 10, 7.5, '🥈 Solid', 'Ahri', 103, 'RANKED_SOLO_5x5', 22, 'II', 'GOLD', 90, 'I', 'GOLD', 12, '', '');
			INSERT INTO LeagueGames VALUES (3, 3, 'EUW1_800', 1767225600000, 1800, 0, 1, 9, 2, 100, 9000, 5, 3, 2.1, '🤡 Anchor', 'Teemo', 17, 'RANKED_SOLO_5x5', -18, 'IV', 'IRON', 10, 'IV', 'IRON', 0, '', '');
		`);
		return db;
	};

	it('merges the per-server players into shared accounts', () => {
		const db = createLegacyDatabase();
		expect(applyMigrations(db)).toEqual([1, 2]);

		// Migration 2: inhouses off for the existing servers.
		expect(queryAll('SELECT id, flexToggle, tftToggle, inhouseToggle, lang FROM servers ORDER BY id')).toEqual([
			{ id: 'g1', flexToggle: 1, tftToggle: 0, inhouseToggle: 0, lang: 'fr' },
			{ id: 'g2', flexToggle: 0, tftToggle: 1, inhouseToggle: 0, lang: 'en' },
		]);

		// The most recently updated row gives the name; the most advanced
		// match id wins for each game.
		const p1 = findAccountByPuuid('p1')!;
		expect(p1).toMatchObject({ gameName: 'New', lastLeagueMatchId: 'EUW1_700', lastTftMatchId: 'EUW1_10' });
		expect(listAccountsOfServer('g1').map(a => a.puuid)).toEqual(['p1']);
		expect(listAccountsOfServer('g2').map(a => a.puuid).sort()).toEqual(['p1', 'p2']);

		// Most recently updated queue row wins; null daily counters become 0.
		expect(getQueueRank(p1.id, SOLO)).toMatchObject({
			currentTier: 'GOLD', currentRank: 'I', currentLP: 55, oldLP: 90,
			dayWins: 2, dayLosses: 1, dayStartLP: 80, dayStartAt: Date.parse('2026-02-01T06:33:00Z'),
		});

		// The duplicated game is kept once; labels become positions.
		expect(queryAll('SELECT accountId, matchId, teamRankPosition, win FROM league_games ORDER BY matchId')).toEqual([
			{ accountId: p1.id, matchId: 'EUW1_700', teamRankPosition: 1, win: 1 },
			{ accountId: findAccountByPuuid('p2')!.id, matchId: 'EUW1_800', teamRankPosition: 4, win: 0 },
		]);

		// Old tables are gone.
		expect(queryAll(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'legacy_%'`)).toEqual([]);
	});
});
