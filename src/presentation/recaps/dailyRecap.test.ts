import { describe, expect, it, vi } from 'vitest';
import type { Account, QueueRank } from '../../database/types';
import { GameQueueType } from '../../tracking/GameQueueType';
import { generateDailyPlayerRecaps, summarizeDaily } from '../../tracking/dailyData';
import type { RecapLeagueGame, RecapTFTGame } from '../../tracking/recapStats';
import { V2_LIMITS } from '../components/limits';
import { EXPORTING_EXAMPLES, exportExample, viewAccent, viewMeasure, viewTexts } from '../inspect';
import { buildDailyRecapViews, MAX_SQUARES } from './dailyRecap';

vi.mock('../../riot/ddragon', () => ({ getChampionNameResolver: vi.fn(), getTraitNameResolver: vi.fn() }));

const SOLO = GameQueueType.RANKED_SOLO_5x5;
const TFT = GameQueueType.RANKED_TFT;

const account = (id: number, gameName: string): Account => ({
	id, puuid: `p${id}`, tftPuuid: `t${id}`, region: 'EUW', gameName, tagLine: 'EUW', lastLeagueMatchId: null, lastTftMatchId: null,
});
const alice = account(1, 'Alice');
const bob = account(2, 'Bob');
const carol = account(3, 'Carol');

const queueRank = (accountId: number, overrides: Partial<QueueRank> = {}): QueueRank => ({
	accountId, queueType: SOLO,
	currentTier: 'GOLD', currentRank: 'II', currentLP: 62,
	oldTier: null, oldRank: null, oldLP: null,
	dayWins: 3, dayLosses: 1,
	dayStartTier: 'GOLD', dayStartRank: 'II', dayStartLP: 40, dayStartAt: null,
	...overrides,
});

let counter = 0;
const leagueGame = (overrides: Partial<RecapLeagueGame & { queueType: string }> = {}): RecapLeagueGame & { queueType: string } => ({
	matchId: `EUW1_${++counter}`, queueType: SOLO,
	gameEndTimestamp: new Date(2026, 10, 29, 20, counter).getTime(), gameDurationSeconds: 30 * 60, win: true, lpGain: 20,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	kills: 6, deaths: 3, assists: 9, totalCS: 210, scoreRating: 7, teamRankPosition: 1, championName: 'Ahri',
	...overrides,
});

const tftGame = (overrides: Partial<RecapTFTGame & { queueType: string }> = {}): RecapTFTGame & { queueType: string } => ({
	matchId: `EUW1_${++counter}`, queueType: TFT,
	gameEndTimestamp: new Date(2026, 10, 29, 20, counter).getTime(), gameDurationSeconds: 35 * 60, win: true, lpGain: 30,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	placement: 2, level: 8, mainTraits: 'Bruiser, Sniper',
	...overrides,
});

const DAY = new Date(2026, 10, 29, 6, 33); // a Sunday

// The messages use no-break spaces before units ("62 LP", "75 %").
const plain = (value: string): string => value.replace(/\u00a0/g, ' ');
const texts = (view: Parameters<typeof viewTexts>[0]): string[] => viewTexts(view).map(plain);

describe('generateDailyPlayerRecaps', () => {
	it('keeps the players who played, best LP change first, with their games of the queue', () => {
		const games = new Map([[1, [leagueGame(), leagueGame({ queueType: GameQueueType.RANKED_FLEX_SR })]]]);
		const recaps = generateDailyPlayerRecaps([alice, bob, carol], [
			queueRank(1, { currentLP: 62 }),
			queueRank(2, { currentLP: 90 }),
			queueRank(3, { dayWins: 0, dayLosses: 0 }),
		], games);
		expect(recaps.map(recap => [recap.account.gameName, recap.lpChange])).toEqual([['Bob', 50], ['Alice', 22]]);
		expect(recaps[1].games).toHaveLength(1);
	});

	it('lists players in placements after everyone else, losers included', () => {
		const recaps = generateDailyPlayerRecaps([alice, bob, carol], [
			queueRank(1, { dayStartTier: null, dayStartRank: null, dayStartLP: null }),
			queueRank(2, { currentLP: 20 }),
			queueRank(3, { currentLP: 70 }),
		], new Map());
		expect(recaps.map(recap => recap.account.gameName)).toEqual(['Carol', 'Bob', 'Alice']);
	});

	it('keeps inhouse players without a rank, best win balance first', () => {
		const inhouse = (accountId: number, dayWins: number, dayLosses: number) => queueRank(accountId, {
			queueType: GameQueueType.INHOUSE, currentTier: null, currentRank: null, currentLP: null,
			dayStartTier: null, dayStartRank: null, dayStartLP: null, dayWins, dayLosses,
		});
		const recaps = generateDailyPlayerRecaps([alice, bob, carol], [inhouse(1, 1, 2), inhouse(2, 3, 1), inhouse(3, 2, 0)], new Map());
		expect(recaps.map(recap => [recap.account.gameName, recap.lpChange])).toEqual([['Bob', null], ['Carol', null], ['Alice', null]]);
	});

	it('does not invent an LP change without a start-of-day rank', () => {
		const [recap] = generateDailyPlayerRecaps([alice], [queueRank(1, { dayStartTier: null, dayStartRank: null, dayStartLP: null })], new Map());
		expect(recap.lpChange).toBeNull();
	});
});

describe('summarizeDaily', () => {
	it('counts a match played by two tracked players once, but both participations', () => {
		const shared = leagueGame({ matchId: 'EUW1_SHARED' });
		const players = generateDailyPlayerRecaps([alice, bob], [
			queueRank(1, { dayWins: 2, dayLosses: 0, currentLP: 60 }),
			queueRank(2, { dayWins: 1, dayLosses: 0, currentLP: 50 }),
		], new Map([[1, [shared, leagueGame()]], [2, [shared]]]));
		const summary = summarizeDaily(SOLO, players);
		expect(summary).toMatchObject({ uniqueGames: 2, participations: 3, wins: 3, losses: 0, activePlayers: 2, totalLp: 20 + 10, unknownLpPlayers: 0 });
		expect(summary.timePlayedSeconds).toBe(3 * 30 * 60);
	});

	it('does not add up LP that is unknown', () => {
		const players = generateDailyPlayerRecaps([alice, bob], [
			queueRank(1, { dayStartTier: null, dayStartRank: null, dayStartLP: null }),
			queueRank(2),
		], new Map());
		expect(summarizeDaily(SOLO, players)).toMatchObject({ totalLp: 22, unknownLpPlayers: 1 });
	});

	it('has no LP for an inhouse', () => {
		const players = generateDailyPlayerRecaps([alice], [queueRank(1, {
			queueType: GameQueueType.INHOUSE, currentTier: null, currentRank: null, currentLP: null,
			dayStartTier: null, dayStartRank: null, dayStartLP: null,
		})], new Map());
		expect(summarizeDaily(GameQueueType.INHOUSE, players)).toMatchObject({ totalLp: null, unknownLpPlayers: 0 });
	});
});

describe('buildDailyRecapViews', () => {
	const players = generateDailyPlayerRecaps([alice, bob], [
		queueRank(1, { currentTier: 'PLATINUM', currentRank: 'IV', currentLP: 10, dayStartTier: 'GOLD', dayStartRank: 'I', dayStartLP: 80 }),
		queueRank(2, { currentLP: 20, dayWins: 1, dayLosses: 3 }),
	], new Map([[1, [leagueGame(), leagueGame({ championName: 'MonkeyKing', win: false }), leagueGame(), leagueGame()]]]));

	it('opens with the day\'s LP, a collective summary and the awards', () => {
		const [view] = buildDailyRecapViews([{ queueType: SOLO, players }], DAY, 'fr', { champion: raw => raw === 'MonkeyKing' ? 'Wukong' : raw, trait: raw => raw });
		const [header, awards] = texts(view);
		expect(header).toBe([
			'**RÉCAP QUOTIDIEN · RANKED SOLO/DUO**',
			'## Dimanche 29 novembre',
			'# +10 LP',
			'-# 8 parties · 4V – 4D · 50 % · 2 joueurs actifs · 2h 00min',
		].join('\n'));
		expect(awards).toBe('🏆 Joueur du jour — **Alice#EUW** (+30 LP)\n🥶 Journée difficile — **Bob#EUW** (−20 LP)');
		expect(viewAccent(view)).toBe(0x0078d4);
	});

	it('gives each player the squares of the day in order, then the champions', () => {
		const [view] = buildDailyRecapViews([{ queueType: SOLO, players }], DAY, 'fr', { champion: raw => raw === 'MonkeyKing' ? 'Wukong' : raw, trait: raw => raw });
		const alicePart = texts(view)[2];
		expect(alicePart).toBe([
			'🥇 **Alice#EUW** · +30 LP',
			'-# Or I 80 LP → Platine IV 10 LP · Promotion',
			'3V – 1D · 75 % · 2h 00min',
			'🟩🟥🟩🟩',
			'Ahri ×3 · Wukong',
		].join('\n'));
		// No saved games (counters only): no squares, no time, no champions.
		expect(texts(view)[3]).toBe('🥈 **Bob#EUW** · −20 LP\n-# Or II 40 LP → Or II 20 LP\n1V – 3D · 25 %');
	});

	it('keeps the latest squares of a long day and counts the others', () => {
		const games = Array.from({ length: MAX_SQUARES + 5 }, (_, index) => leagueGame({ win: index % 2 === 0 }));
		const [recap] = generateDailyPlayerRecaps([alice], [queueRank(1, { dayWins: 13, dayLosses: 12 })], new Map([[1, games]]));
		const [view] = buildDailyRecapViews([{ queueType: SOLO, players: [recap] }], DAY, 'en');
		const squares = texts(view).join('\n').split('\n').find(line => line.includes('🟩'))!;
		expect([...squares.split(' ')[0]]).toHaveLength(MAX_SQUARES);
		expect(squares.endsWith('+5')).toBe(true);
	});

	it('shows TFT placements without a win rate, gold for a first place', () => {
		const [view] = buildDailyRecapViews([{
			queueType: TFT,
			players: [{
				account: alice,
				queue: queueRank(1, { queueType: TFT, dayWins: 3, dayLosses: 1, dayStartTier: null, dayStartRank: null, dayStartLP: null }),
				lpChange: null,
				games: [tftGame({ placement: 1 }), tftGame({ placement: 4 }), tftGame({ placement: 6 }), tftGame({ placement: 2 })],
			}],
		}], DAY, 'en');
		const [header, player] = texts(view);
		expect(header).toBe([
			'**DAILY RECAP · RANKED TFT**',
			'## Sunday, November 29',
			'# 4 games',
			'-# avg placement 3.3 · 1 Top 1 · 1 active player · 2h 20min',
		].join('\n'));
		expect(player).toBe([
			'🥇 **Alice#EUW** · 🆕 Placements',
			'-# Gold II 62 LP',
			'3W – 1L · 75% · 2h 20min',
			'🟨🟩🟥🟩',
			'🎯 Avg placement 3.3 · 1 Top 1',
		].join('\n'));
	});

	it('shows the balance of the day of an inhouse, with no LP', () => {
		const inhouse = (accountId: number, dayWins: number, dayLosses: number) => queueRank(accountId, {
			queueType: GameQueueType.INHOUSE, currentTier: null, currentRank: null, currentLP: null,
			dayStartTier: null, dayStartRank: null, dayStartLP: null, dayWins, dayLosses,
		});
		const recaps = generateDailyPlayerRecaps([alice, bob], [inhouse(1, 1, 2), inhouse(2, 3, 1)], new Map());
		const [view] = buildDailyRecapViews([{ queueType: GameQueueType.INHOUSE, players: recaps }], DAY, 'fr');
		const all = texts(view);
		expect(all[0]).toContain('# 4V – 3D');
		expect(all[0]).not.toContain('LP');
		expect(all.join('\n')).not.toContain('→');
		expect(viewAccent(view)).toBe(0xe67e22);
	});

	it('gives every queue its own container and skips queues nobody played', () => {
		const [view] = buildDailyRecapViews([{ queueType: SOLO, players }, { queueType: GameQueueType.RANKED_FLEX_SR, players }, { queueType: TFT, players: [] }], DAY, 'fr');
		expect(view.components).toHaveLength(2);
	});

	it('splits a very large server over several messages without losing a player', () => {
		const accounts = Array.from({ length: 100 }, (_, index) => account(index + 1, `Joueur${index + 1}`));
		const ranks = accounts.map(({ id }) => queueRank(id, { currentLP: 40 + (id % 40) }));
		const many = generateDailyPlayerRecaps(accounts, ranks, new Map());
		const views = buildDailyRecapViews([{ queueType: SOLO, players: many }], DAY, 'fr');
		expect(views.length).toBeGreaterThan(1);
		for (const view of views) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
		}
		const all = views.flatMap(texts).join('\n');
		for (const { gameName } of accounts) expect(all).toContain(`**${gameName}#EUW**`);
		expect(all).toContain('suite');
	});
});

it.runIf(EXPORTING_EXAMPLES)('exports the example payloads', () => {
	const players = generateDailyPlayerRecaps([alice, bob], [
		queueRank(1, { currentTier: 'PLATINUM', currentRank: 'IV', currentLP: 10, dayStartTier: 'GOLD', dayStartRank: 'I', dayStartLP: 80 }),
		queueRank(2, { currentLP: 20, dayWins: 1, dayLosses: 3 }),
	], new Map([[1, [leagueGame(), leagueGame({ championName: 'MonkeyKing', win: false }), leagueGame(), leagueGame()]]]));
	exportExample('recap-daily', buildDailyRecapViews([{ queueType: SOLO, players }], DAY, 'fr', { champion: raw => raw === 'MonkeyKing' ? 'Wukong' : raw, trait: raw => raw }));
});
