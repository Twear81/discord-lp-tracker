import { describe, expect, it, vi } from 'vitest';
import type { Account } from '../../database/types';
import { GameQueueType } from '../../tracking/GameQueueType';
import { computeAwards, type PeriodQueueRecap, summarizePeriod } from '../../tracking/periodData';
import { V2_LIMITS } from '../components/limits';
import { EXPORTING_EXAMPLES, exportExample, exportImage, viewAccent, viewLinks, viewMeasure, viewTexts } from '../inspect';
import { renderYearBanner } from '../images/yearBanner';
import { buildMonthlyRecapViews } from './monthlyRecap';
import { buildYearlyRecapViews, conclusionLines } from './yearlyRecap';
import { getTranslations } from '../../translation/translation';
import { calculateLeagueStats, calculateTFTStats, type RecapLeagueGame, type RecapTFTGame } from '../../tracking/recapStats';

vi.mock('../../riot/ddragon', () => ({ getChampionNameResolver: vi.fn(), getTraitNameResolver: vi.fn() }));

const SOLO = GameQueueType.RANKED_SOLO_5x5;
const TFT = GameQueueType.RANKED_TFT;

const account = (id: number, gameName: string): Account => ({
	id, puuid: `p${id}`, tftPuuid: `t${id}`, region: 'EUW', gameName, tagLine: 'EUW', lastLeagueMatchId: null, lastTftMatchId: null,
});
const alice = account(1, 'Alice');
const bob = account(2, 'Bob');
const carol = account(3, 'Carol');

let matchCounter = 0;
const leagueGame = (overrides: Partial<RecapLeagueGame & { queueType: string }> = {}): RecapLeagueGame & { queueType: string } => ({
	matchId: `EUW1_${++matchCounter}`,
	queueType: SOLO,
	gameEndTimestamp: new Date(2026, 10, 29, 20, 0).getTime(), gameDurationSeconds: 30 * 60, win: true, lpGain: 20,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	kills: 6, deaths: 3, assists: 9, totalCS: 210, scoreRating: 7, teamRankPosition: 1, championName: 'Ahri',
	...overrides,
});

const tftGame = (overrides: Partial<RecapTFTGame> = {}): RecapTFTGame => ({
	matchId: `EUW1_${++matchCounter}`,
	gameEndTimestamp: new Date(2026, 10, 29, 20, 0).getTime(), gameDurationSeconds: 35 * 60, win: true, lpGain: 30,
	tierBefore: null, rankBefore: null, lpBefore: null, tierAfter: null, rankAfter: null, lpAfter: null,
	placement: 2, level: 8, mainTraits: 'Bruiser, Sniper',
	...overrides,
});


const plain = (value: string): string => value.replace(/\u00a0/g, ' ');
const texts = (view: Parameters<typeof viewTexts>[0]): string[] => viewTexts(view).map(plain);
const NAMES = { champion: (raw: string) => raw === 'MonkeyKing' ? 'Wukong' : raw, trait: (raw: string) => raw === 'Sniper' ? 'Sharpshooter' : raw };

const NOVEMBER = { kind: 'month', month: 11, year: 2026 } as const;
const YEAR = { kind: 'year', year: 2026 } as const;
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
		{ player: alice, stats: calculateLeagueStats(aliceGames, 'fr'), games: aliceGames },
		{ player: bob, stats: calculateLeagueStats(bobGames, 'fr'), games: bobGames },
	],
	favorite: { name: 'Ahri', games: 7, winrate: 85 },
};

describe('computeAwards', () => {
	it('gives winrate, KDA and grinder only to players with enough games, in display order', () => {
		const awards = computeAwards(recap, NOVEMBER);
		// Bob's 3 games are under the 5-game minimum, despite his KDA.
		expect(awards.map(award => [award.id, award.player.gameName])).toEqual([
			['biggestGain', 'Alice'], ['bestWinrate', 'Alice'], ['bestKda', 'Alice'], ['grinder', 'Alice'], ['longestStreak', 'Alice'],
		]);
		expect(awards[0].value).toBe(50);
	});

	it('has no award for a single player, nor an LP award for an inhouse', () => {
		expect(computeAwards({ ...recap, entries: [recap.entries[0]] }, NOVEMBER)).toEqual([]);
		expect(computeAwards({ ...recap, queueType: GameQueueType.INHOUSE }, NOVEMBER).map(award => award.id)).not.toContain('biggestGain');
	});

	it('adds the worst month to a yearly recap, only if it lost LP', () => {
		expect(computeAwards(recap, YEAR).map(award => [award.id, award.player.gameName])).toContainEqual(['worstMonth', 'Bob']);
		expect(computeAwards(recap, NOVEMBER).map(award => award.id)).not.toContain('worstMonth');
		const happy = { ...recap, entries: [recap.entries[0], { ...recap.entries[0], player: bob }] };
		expect(computeAwards(happy, YEAR).map(award => award.id)).not.toContain('worstMonth');
	});

	it('counts the TFT awards on placements', () => {
		const games = [tftGame({ placement: 1 }), tftGame({ placement: 2 })];
		const tft: PeriodQueueRecap = {
			kind: 'tft', queueType: TFT,
			entries: [
				{ player: carol, stats: calculateTFTStats(games), games },
				{ player: bob, stats: calculateTFTStats([tftGame({ placement: 8, win: false })]), games: [tftGame({ placement: 8, win: false })] },
			],
		};
		expect(computeAwards(tft, NOVEMBER).map(award => award.id)).toEqual(['biggestGain', 'mostFirsts', 'grinder']);
	});
});

describe('summarizePeriod', () => {
	it('counts a match played by two tracked players once', () => {
		const shared = leagueGame({ matchId: 'EUW1_SHARED' });
		const games = [shared, leagueGame()];
		const duo: PeriodQueueRecap = {
			...recap,
			entries: [
				{ player: alice, stats: calculateLeagueStats(games, 'fr'), games },
				{ player: bob, stats: calculateLeagueStats([shared], 'fr'), games: [shared] },
			],
		};
		expect(summarizePeriod(duo)).toMatchObject({ uniqueGames: 2, participations: 3, wins: 3, losses: 0, activePlayers: 2, totalLp: 60 });
	});
});

describe('buildMonthlyRecapViews', () => {
	const build = (recaps: PeriodQueueRecap[] = [recap], lang = 'fr') => buildMonthlyRecapViews(recaps, NOVEMBER, lang, { names: NAMES, championIcons: new Map([['Ahri', 'https://example.test/ahri.png']]) });

	it('opens with the collective summary, then the awards, all visible at once', () => {
		const [view] = build();
		const [header, awards, favorite] = texts(view);
		expect(header).toBe([
			'**RÉCAP MENSUEL · RANKED SOLO/DUO**',
			'## Novembre 2026',
			'# +5 LP',
			'-# 10 parties · 6V – 4D · 60 % · 2 joueurs actifs · 5h 00min',
		].join('\n'));
		expect(awards.split('\n')).toEqual([
			'🏆 Plus gros gain — **Alice#EUW** (+50 LP)',
			'🎯 Meilleur winrate — **Alice#EUW** (86 % · 7 parties)',
			'⚔️ Meilleur KDA — **Alice#EUW** (5,00)',
			'⏱️ Plus gros grinder — **Alice#EUW** (7 parties · 3h 30min)',
			'🔥 Plus longue série — **Alice#EUW** (6)',
		]);
		expect(favorite).toBe('🧙 Champion du serveur — **Ahri** (7 parties)');
		expect(viewAccent(view)).toBe(0x0078d4);
	});

	it('sums each player up: rank progression and peak, KDA, streak, favorites', () => {
		const [view] = build();
		const alicePart = texts(view).find(part => part.startsWith('🥇'))!;
		expect(alicePart.split('\n')).toEqual([
			'🥇 **Alice#EUW** · +50 LP',
			'-# Or I 60 LP → Or I 90 LP · Pic Platine IV 30 LP',
			'6V – 1D · 86 % · 7 parties · 3h 30min',
			'6,0 / 3,0 / 9,0 · 5,00 KDA · Score 7,0 (🥈 Solide) · 7,0 CS/min',
			'Série de 6 victoires',
			'Champions favoris : Ahri (7 · 86 %)',
		]);
		expect(texts(view).find(part => part.startsWith('🥈'))).toContain('**Bob#EUW** · −45 LP');
	});

	it('shows the emblem of the rank reached as the thumbnail of each player', () => {
		const json = JSON.stringify(build()[0].components.map(component => component.toJSON()));
		expect(json).toContain('emblem-gold.png');
	});

	it('shows no LP, rank or emblem for an inhouse', () => {
		const views = build([{ ...recap, queueType: GameQueueType.INHOUSE }]);
		const all = views.flatMap(texts).join('\n');
		expect(all).toContain('RÉCAP MENSUEL · INHOUSE');
		expect(all).not.toContain('LP');
		expect(all).not.toContain('→');
		expect(JSON.stringify(views[0].components.map(component => component.toJSON()))).not.toContain('emblem');
	});

	it('uses the TFT stats and resolves trait names, in English', () => {
		const games = [tftGame({ placement: 1 }), tftGame({ placement: 6, win: false })];
		const tft: PeriodQueueRecap = { kind: 'tft', queueType: TFT, entries: [{ player: carol, stats: calculateTFTStats(games), games }] };
		const [view] = build([tft], 'en');
		const all = texts(view);
		expect(all[0]).toContain('MONTHLY RECAP · RANKED TFT');
		expect(all[0]).toContain('avg placement 3.5');
		// No known rank in these games: no progression line.
		expect(all[1].split('\n').slice(1)).toEqual([
			'1W – 1L · 50% · 2 games · 1h 10min',
			'Avg placement 3.5 · 1 Top 1 · Level 8.0',
			'Favorite traits : Bruiser (2 · 50%), Sharpshooter (2 · 50%)',
		]);
	});

	it('keeps every player of a very large server, within the Discord limits', () => {
		const accounts = Array.from({ length: 80 }, (_, index) => account(index + 100, `Joueur${index}`));
		const entries = accounts.map(player => {
			const games = many(6, { lpGain: 5 });
			return { player, stats: calculateLeagueStats(games, 'fr'), games };
		});
		const views = build([{ ...recap, entries }]);
		expect(views.length).toBeGreaterThan(1);
		for (const view of views) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
		}
		const all = views.flatMap(texts).join('\n');
		for (const { gameName } of accounts) expect(all).toContain(`**${gameName}#EUW**`);
	});
});

describe('buildYearlyRecapViews', () => {
	const banner = Buffer.from('png');
	const build = (recaps: PeriodQueueRecap[] = [recap], lang = 'fr', banners = new Map([[SOLO, banner]])) =>
		buildYearlyRecapViews(recaps, YEAR, lang, { names: NAMES, championIcons: new Map([['Ahri', 'https://example.test/ahri.png']]) }, banners);

	it('opens with the banner, then the summary, the awards with their funny names, the players', () => {
		const [view] = build();
		expect(view.files).toHaveLength(1);
		expect(view.files[0].name).toBe(`yearly-${SOLO}-2026.png`);
		const json = JSON.stringify(view.components.map(component => component.toJSON()));
		expect(json).toContain(`attachment://yearly-${SOLO}-2026.png`);
		const all = texts(view);
		expect(all[0]).toContain('**RÉCAP ANNUEL · RANKED SOLO/DUO**');
		expect(all[0]).not.toContain('## 2026');
		expect(all[1]).toContain('👑 Roi de l\'ascension — **Alice#EUW** (+50 LP)');
		expect(all[1]).toContain('🫠 Le mois à oublier — **Bob#EUW** (−45 LP)');
	});

	it('shows the complete stats of a player, with the best and worst months and the favorites apart', () => {
		const [view] = build();
		const all = texts(view);
		const alicePart = all.find(part => part.startsWith('🥇'))!;
		expect(alicePart).toContain('Meilleur mois : Novembre (+50 LP)');
		expect(alicePart).not.toContain('Mois à oublier');
		expect(alicePart).not.toContain('Champions favoris');
		expect(all).toContain('Champions favoris : Ahri (7 · 86 %)');
		const bobPart = all.find(part => part.startsWith('🥈'))!;
		expect(bobPart).toContain('Mois à oublier : Novembre (−45 LP)');
		expect(bobPart).not.toContain('Meilleur mois');
	});

	it('puts the champion portrait next to the favorites', () => {
		const json = JSON.stringify(build()[0].components.map(component => component.toJSON()));
		expect(json).toContain('https://example.test/ahri.png');
	});

	it('goes out without the banner when it could not be drawn', () => {
		const [view] = build([recap], 'fr', new Map());
		expect(view.files).toHaveLength(0);
		expect(texts(view)[0]).toContain('## 2026');
	});

	it('ends with a remark that does not add up LP across queues', () => {
		const t = getTranslations('fr');
		const lines = conclusionLines(t, [recap, { ...recap, queueType: GameQueueType.RANKED_FLEX_SR }]);
		expect(lines[0]).toMatch(/heures de jeu cumulées/);
		expect(lines[1]).toContain('**Solo/Duo**');
		expect(lines.at(-1)).toMatch(/^\*Rendez-vous/);
		const views = build([recap, { ...recap, queueType: GameQueueType.RANKED_FLEX_SR }], 'fr', new Map());
		expect(texts(views.at(-1)!).at(-1)).toContain('Rendez-vous');
	});

	it('splits a very large server over several messages without losing a player or a stat', () => {
		const accounts = Array.from({ length: 60 }, (_, index) => account(index + 100, `Joueur${index}`));
		const entries = accounts.map(player => {
			const games = many(25, { lpGain: 5 });
			return { player, stats: calculateLeagueStats(games, 'fr'), games };
		});
		const banners = new Map([[SOLO, banner]]);
		const views = build([{ ...recap, entries }], 'fr', banners);
		expect(views.length).toBeGreaterThan(1);
		for (const view of views) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
			expect(view.files.length).toBeLessThanOrEqual(V2_LIMITS.attachments);
		}
		const all = views.flatMap(texts).join('\n');
		for (const { gameName } of accounts) expect(all).toContain(`**${gameName}#EUW**`);
		expect(all.match(/Champions favoris/g)).toHaveLength(60);
		expect(views.flatMap(view => viewLinks(view))).toEqual([]);
	});
});

it.runIf(EXPORTING_EXAMPLES)('exports the example payloads', async () => {
	const assets = { names: NAMES, championIcons: new Map([['Ahri', 'https://example.test/ahri.png']]) };
	exportExample('recap-monthly', buildMonthlyRecapViews([recap], NOVEMBER, 'fr', assets));
	const banner = await renderYearBanner({ year: 2026, queueLabel: 'Ranked Solo/Duo', subtitle: 'Récap annuel' });
	exportImage('recap-yearly-banner.png', banner);
	exportExample('recap-yearly', buildYearlyRecapViews([recap], YEAR, 'fr', assets, new Map(banner ? [[SOLO, banner]] : [])));
});
