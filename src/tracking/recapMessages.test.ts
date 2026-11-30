import { describe, expect, it, vi } from 'vitest';
import type { Account, QueueRank } from '../database/types';
import { GameQueueType } from './GameQueueType';
import { buildDailyRecapEmbeds, buildPeriodRecapEmbeds, generateDailyPlayerRecaps, type PeriodQueueRecap } from './recapMessages';
import { calculateLeagueStats, calculateTFTStats, type RecapLeagueGame, type RecapTFTGame } from './recapStats';

vi.mock('../riot/ddragon', () => ({ getChampionNameResolver: vi.fn(), getTraitNameResolver: vi.fn() }));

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

const leagueGame = (overrides: Partial<RecapLeagueGame & { queueType: string }> = {}): RecapLeagueGame & { queueType: string } => ({
	queueType: SOLO,
	gameEndTimestamp: new Date(2026, 10, 29, 20, 0).getTime(), gameDurationSeconds: 30 * 60, win: true, lpGain: 20,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	kills: 6, deaths: 3, assists: 9, totalCS: 210, scoreRating: 7, teamRankPosition: 1, championName: 'Ahri',
	...overrides,
});

const tftGame = (overrides: Partial<RecapTFTGame> = {}): RecapTFTGame => ({
	gameEndTimestamp: new Date(2026, 10, 29, 20, 0).getTime(), gameDurationSeconds: 35 * 60, win: true, lpGain: 30,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	placement: 2, level: 8, mainTraits: 'Bruiser, Sniper',
	...overrides,
});

const DAY = new Date(2026, 10, 29, 6, 33); // a Sunday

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

		const [embed] = buildDailyRecapEmbeds([{ queueType: GameQueueType.INHOUSE, players: recaps }], DAY, 'fr');
		expect(embed.data.title).toBe('🏠 Récap quotidien Inhouse — dimanche 29 novembre');
		expect(embed.data.description).toBeUndefined();
		expect(embed.data.fields?.[0]).toEqual({ name: '🥇 Bob#EUW', value: '🏆 3V – 1D (75%)', inline: false });
	});

	it('does not invent an LP change without a start-of-day rank', () => {
		const [recap] = generateDailyPlayerRecaps([alice], [queueRank(1, { dayStartTier: null, dayStartRank: null, dayStartLP: null })], new Map());
		expect(recap.lpChange).toBeNull();
	});
});

describe('buildDailyRecapEmbeds', () => {
	const players = generateDailyPlayerRecaps([alice, bob], [
		queueRank(1, { currentTier: 'PLATINUM', currentRank: 'IV', currentLP: 10, dayStartTier: 'GOLD', dayStartRank: 'I', dayStartLP: 80 }),
		queueRank(2, { currentLP: 20, dayWins: 1, dayLosses: 3 }),
	], new Map([[1, [leagueGame(), leagueGame({ championName: 'MonkeyKing' }), leagueGame()]]]));

	it('dates the recap, names the day\'s best and worst, and ranks the players', () => {
		const [embed] = buildDailyRecapEmbeds([{ queueType: SOLO, players }], DAY, 'fr', { champion: raw => raw === 'MonkeyKing' ? 'Wukong' : raw, trait: raw => raw });
		expect(embed.data.title).toBe('📈 Récap quotidien SoloQ — dimanche 29 novembre');
		expect(embed.data.description).toBe('🏆 Joueur du jour — **Alice#EUW** (+30 LP)\n🥶 Journée difficile — **Bob#EUW** (-20 LP)');
		expect(embed.data.fields?.[0]).toEqual({
			name: '🥇 Alice#EUW · 📈 +30 LP',
			value: '🏆 3V – 1D (75%) · ⏱️ 1h 30min\n🟨 Or I · 80 LP ➡️ 🟩 Platine IV · 10 LP 🎉\n🧙 Ahri ×2 · Wukong',
			inline: false,
		});
		// No game rows (e.g. saved before the update): no time, no champions.
		expect(embed.data.fields?.[1].value).toBe('🏆 1V – 3D (25%)\n🟨 Or II · 40 LP ➡️ 🟨 Or II · 20 LP');
	});

	it('shows placements without an LP change, and TFT placements', () => {
		const [embed] = buildDailyRecapEmbeds([{
			queueType: TFT,
			players: [{ account: alice, queue: queueRank(1, { queueType: TFT, dayStartTier: null, dayStartRank: null, dayStartLP: null }), lpChange: null, games: [tftGame({ placement: 1 }), tftGame({ placement: 4 })] }],
		}], DAY, 'en');
		expect(embed.data.title).toBe('📈 TFT daily recap — Sunday, November 29');
		expect(embed.data.description).toBeUndefined();
		expect(embed.data.fields?.[0].name).toBe('🥇 Alice#EUW · 🆕 Placements');
		expect(embed.data.fields?.[0].value).toBe('🏆 3W – 1L (75%) · ⏱️ 1h 10min\nUnranked ➡️ 🟨 Gold II · 62 LP\n🎯 Avg placement 2.5 · 🥇 ×1');
	});

	it('gives every queue its own embed', () => {
		const embeds = buildDailyRecapEmbeds([{ queueType: SOLO, players }, { queueType: GameQueueType.RANKED_FLEX_SR, players }, { queueType: TFT, players: [] }], DAY, 'fr');
		expect(embeds.map(embed => embed.data.title?.split(' — ')[0])).toEqual(['📈 Récap quotidien SoloQ', '📈 Récap quotidien Flex']);
	});
});

describe('buildPeriodRecapEmbeds', () => {
	const NOVEMBER = { kind: 'month', month: 11, year: 2026 } as const;
	const many = (count: number, overrides: Partial<RecapLeagueGame> = {}) =>
		Array.from({ length: count }, (_, index) => leagueGame({ gameEndTimestamp: new Date(2026, 10, index + 1).getTime(), ...overrides }));

	const aliceGames = [
		leagueGame({ gameEndTimestamp: new Date(2026, 10, 1).getTime(), tierBefore: 'GOLD', rankBefore: 'I', lpBefore: 60, tierAfter: 'PLATINUM', rankAfter: 'IV', lpAfter: 30 }),
		...many(5, { lpGain: 10 }),
		leagueGame({ gameEndTimestamp: new Date(2026, 10, 20).getTime(), win: false, lpGain: -20, tierBefore: 'PLATINUM', rankBefore: 'IV', lpBefore: 30, tierAfter: 'GOLD', rankAfter: 'I', lpAfter: 90 }),
	];
	const bobGames = many(3, { win: false, lpGain: -15, kills: 20, deaths: 1, championName: 'Zed' });
	const recap: PeriodQueueRecap = {
		kind: 'league',
		queueType: SOLO,
		entries: [
			{ player: alice, stats: calculateLeagueStats(aliceGames, 'fr') },
			{ player: bob, stats: calculateLeagueStats(bobGames, 'fr') },
		],
		favorite: { name: 'Ahri', games: 7, winrate: 85 },
	};

	it('opens with the awards, KDA and winrate only for players with enough games', () => {
		const [embed] = buildPeriodRecapEmbeds([recap], NOVEMBER, 'fr');
		expect(embed.data.title).toBe('📅 Récap mensuel SoloQ — Novembre 2026');
		expect(embed.data.description?.split('\n')).toEqual([
			'🏆 Plus gros gain — **Alice#EUW** (+50 LP)',
			// Bob's 3 games are under the 5-game minimum, despite his KDA.
			'🎯 Meilleur winrate — **Alice#EUW** (86% · 7 parties)',
			'⚔️ Meilleur KDA — **Alice#EUW** (5.00)',
			'⏱️ Plus gros grinder — **Alice#EUW** (7 parties · 3h 30min)',
			'🔥 Plus longue série — **Alice#EUW** (6)',
			'🧙 Champion du serveur — **Ahri** (7 parties)',
		]);
	});

	it('sums each player up in a few lines, rank progression and peak included', () => {
		const [embed] = buildPeriodRecapEmbeds([recap], NOVEMBER, 'fr');
		expect(embed.data.fields?.[0].name).toBe('🥇 Alice#EUW · 📈 +50 LP');
		expect(embed.data.fields?.[0].value.split('\n')).toEqual([
			'🏆 6V – 1D (86%) · 🎮 7 parties · ⏱️ 3h 30min',
			'🟨 Or I · 60 LP ➡️ 🟨 Or I · 90 LP · 🔝 Pic 🟩 Platine IV · 30 LP',
			'⚔️ 6.0/3.0/9.0 (5.00) · ⭐ 7.0 (🥈 Solide) · 🌾 7.0 CS/m',
			'🔥 Série de 6 · 🧙 Ahri (7 · 86%)',
		]);
		expect(embed.data.fields?.[1].name).toBe('🥈 Bob#EUW · 📉 -45 LP');
	});

	it('skips the awards for a single player and adds the best month to the yearly recap', () => {
		const [embed] = buildPeriodRecapEmbeds([{ ...recap, entries: [recap.entries[0]] }], { kind: 'year', year: 2026 }, 'en');
		expect(embed.data.title).toBe('🎆 SoloQ yearly recap — 2026');
		expect(embed.data.description).toBeUndefined();
		expect(embed.data.fields?.[0].value.split('\n').at(-1)).toBe('📅 Best month — November (+50 LP)');
	});

	it('hides a best month that lost LP', () => {
		const [embed] = buildPeriodRecapEmbeds([{ ...recap, entries: [recap.entries[1]] }], { kind: 'year', year: 2026 }, 'fr');
		expect(embed.data.fields?.[0].value).not.toContain('📅');
	});

	it('shows no LP for an inhouse', () => {
		const [embed] = buildPeriodRecapEmbeds([{ ...recap, queueType: GameQueueType.INHOUSE }], NOVEMBER, 'fr');
		expect(embed.data.title).toBe('🏠 Récap mensuel Inhouse — Novembre 2026');
		expect(embed.data.fields?.map(field => field.name)).toEqual(['🥇 Alice#EUW', '🥈 Bob#EUW']);
	});

	it('uses the TFT stats and resolves trait names', () => {
		const tft: PeriodQueueRecap = {
			kind: 'tft',
			queueType: TFT,
			entries: [{ player: carol, stats: calculateTFTStats([tftGame({ placement: 1 }), tftGame({ placement: 6, win: false })]) }],
		};
		const [embed] = buildPeriodRecapEmbeds([tft], NOVEMBER, 'en', { champion: raw => raw, trait: raw => raw === 'Sniper' ? 'Sharpshooter' : raw });
		// No known rank in these games: no progression line.
		expect(embed.data.fields?.[0].value.split('\n').slice(1)).toEqual([
			'🎯 Avg placement 3.5 · 🥇 ×1 · 🌟 Level 8.0',
			'✨ Bruiser (2 · 50%), Sharpshooter (2 · 50%)',
		]);
	});
});
