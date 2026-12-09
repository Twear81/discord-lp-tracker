import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribe } from '../database/accounts';
import { closeDatabase, openDatabase } from '../database/db';
import { saveLeagueGame } from '../database/games';
import { applyMigrations } from '../database/migrations';
import { upsertServer } from '../database/servers';
import type { PlayerLeagueGameInfo } from '../riot';
import { AppError } from '../error/error';
import { GameQueueType } from '../tracking/GameQueueType';
import { EXPORTING_EXAMPLES, exportExample, exportImage, viewMeasure, viewTexts } from '../presentation/inspect';
import { V2_LIMITS } from '../presentation/components/limits';
import { leaderboardScreen, profileScreen } from './leaderboardScreens';

vi.mock('../riot/ddragon', () => ({
	getChampionNameResolver: async () => (raw: string) => raw === 'MonkeyKing' ? 'Wukong' : raw,
	getTraitNameResolver: async () => (raw: string) => raw,
	getChampionIconUrl: async (id: string) => `https://example.test/${id}.png`,
}));

const SOLO = GameQueueType.RANKED_SOLO_5x5;
const NOW = new Date(2026, 10, 29, 12, 0);
const DAY = 24 * 60 * 60 * 1000;

const plain = (value: string): string => value.replace(/\u00a0/g, ' ');
const texts = (view: Parameters<typeof viewTexts>[0]): string[] => viewTexts(view).map(plain);
const json = (view: { components: Array<{ toJSON(): unknown }> }): string => JSON.stringify(view.components.map(component => component.toJSON()));

const follow = (serverId: string, name: string, rank: { tier: string; rank: string; leaguePoints: number } | null, flexRank?: { tier: string; rank: string; leaguePoints: number }) =>
	subscribe(serverId, {
		puuid: `p-${name}`, tftPuuid: `t-${name}`, region: 'EUW', gameName: name, tagLine: 'EUW', lastLeagueMatchId: null, lastTftMatchId: null,
	}, new Map([...(rank ? [[SOLO, rank] as const] : []), ...(flexRank ? [[GameQueueType.RANKED_FLEX_SR, flexRank] as const] : [])])).account;

const game = (overrides: Partial<PlayerLeagueGameInfo> = {}): PlayerLeagueGameInfo => ({
	matchId: 'EUW1_1', gameEndTimestamp: NOW.getTime() - DAY, gameDurationSeconds: 1800, totalCS: 200, assists: 5, deaths: 3, kills: 7,
	damage: 25_000, visionScore: 20, pings: 10, scoreRating: 7.5, teamRankPosition: 1, championId: 103, championName: 'Ahri',
	participantNumber: 1, win: true, queueType: SOLO, customMessage: undefined, ...overrides,
});

describe('leaderboard screens', () => {
	beforeEach(() => {
		applyMigrations(openDatabase(':memory:'));
		upsertServer({ id: 's1', channelId: 'c1', flexToggle: false, tftToggle: false, inhouseToggle: false, lang: 'fr' });
	});
	afterEach(() => closeDatabase());

	it('asks for /init on a server that is not set up', () => {
		expect(() => leaderboardScreen('unknown', undefined, 0, NOW)).toThrow(AppError);
	});

	it('says so when nobody is ranked', () => {
		follow('s1', 'Seul', null);
		expect(texts(leaderboardScreen('s1', undefined, 0, NOW))[0]).toContain('Aucun joueur classé');
	});

	it('shows the podium with emblems, then the rest, sorted by rank', () => {
		const tiers = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];
		tiers.forEach((tier, index) => follow('s1', `J${index}`, { tier, rank: 'II', leaguePoints: 10 }));
		const view = leaderboardScreen('s1', undefined, 0, NOW);
		const all = texts(view).join('\n');
		expect(all).toContain('**CLASSEMENT · RANKED SOLO/DUO**');
		expect(all.indexOf('J4#EUW')).toBeLessThan(all.indexOf('J0#EUW'));
		expect(all).toContain('🥇 **J4#EUW** · Platine II 10 LP');
		expect(all).toContain('#4 **J1#EUW**');
		const markup = json(view);
		expect(markup).toContain('emblem-platinum.png');
		expect(markup).not.toContain('emblem-bronze.png'); // outside the podium
		// Only the queue with players, so no queue select; one select to open a profile.
		expect(markup.match(/"type":3/g)).toHaveLength(1);
	});

	it('splits a big server in pages and keeps every message within the limits', () => {
		for (let index = 0; index < 25; index++) follow('s1', `Joueur${index}`, { tier: 'GOLD', rank: 'IV', leaguePoints: index });
		const pages = [0, 1, 2].map(page => leaderboardScreen('s1', SOLO, page, NOW));
		const names = pages.flatMap(texts).join('\n').match(/Joueur\d+#EUW/g)!;
		expect(new Set(names).size).toBe(25);
		for (const view of pages) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
		}
		// Past the last page: the last page.
		expect(json(leaderboardScreen('s1', SOLO, 99, NOW))).toContain('Page 3 / 3');
		expect(json(leaderboardScreen('s1', SOLO, 0, NOW))).toContain('Page 1 / 3');
	});

	it('offers the queues of the server that have players, Flex only when enabled', () => {
		follow('s1', 'Alice', { tier: 'GOLD', rank: 'II', leaguePoints: 10 }, { tier: 'SILVER', rank: 'I', leaguePoints: 0 });
		expect(json(leaderboardScreen('s1', undefined, 0, NOW))).not.toContain('Changer de file');
		upsertServer({ id: 's1', channelId: 'c1', flexToggle: true, tftToggle: false, inhouseToggle: false, lang: 'fr' });
		const markup = json(leaderboardScreen('s1', undefined, 0, NOW));
		expect(markup).toContain('Changer de file');
		expect(markup).toContain('"label":"Flex"');
		// The select opens the queue it is on.
		expect(texts(leaderboardScreen('s1', GameQueueType.RANKED_FLEX_SR, 0, NOW)).join('\n')).toContain('RANKED FLEX');
	});

	it('shows the 30-day progression of a player', () => {
		const alice = follow('s1', 'Alice', { tier: 'GOLD', rank: 'II', leaguePoints: 40 });
		saveLeagueGame(alice.id, 'EUW1_1', game(), { oldTier: 'GOLD', oldRank: 'II', oldLP: 10, currentTier: 'GOLD', currentRank: 'II', currentLP: 40 } as never, 30);
		saveLeagueGame(alice.id, 'EUW1_2', game({ gameEndTimestamp: NOW.getTime() - 45 * DAY }), null, 99);
		const all = texts(leaderboardScreen('s1', SOLO, 0, NOW)).join('\n');
		expect(all).toContain('+30 LP sur 30 jours');
		expect(all).toContain('1V – 0D');
	});

	it('opens a profile with the rank, the stats, the favorite champion and a chart', async () => {
		const alice = follow('s1', 'Alice', { tier: 'GOLD', rank: 'II', leaguePoints: 40 });
		const snapshot = (before: number, after: number) => ({ oldTier: 'GOLD', oldRank: 'II', oldLP: before, currentTier: 'GOLD', currentRank: 'II', currentLP: after }) as never;
		saveLeagueGame(alice.id, 'EUW1_1', game({ gameEndTimestamp: NOW.getTime() - 3 * DAY }), snapshot(10, 30), 20);
		saveLeagueGame(alice.id, 'EUW1_2', game({ gameEndTimestamp: NOW.getTime() - 2 * DAY, championName: 'MonkeyKing' }), snapshot(30, 40), 10);
		const view = await profileScreen('s1', SOLO, alice.id, 0, NOW);
		const all = texts(view).join('\n');
		expect(all).toContain('**PROFIL · RANKED SOLO/DUO**');
		expect(all).toContain('# Or II 40 LP');
		expect(all).toContain('+30 LP sur 30 jours');
		expect(all).toContain('2 parties · 2V – 0D · 100 % · 1h 00min');
		expect(all).toContain('Meilleur rang (30 jours) : Or II 40 LP');
		expect(all).toContain('KDA moyen');
		expect(all).toContain('**Champion favori**');
		expect(json(view)).toContain('https://example.test/Ahri.png');
		expect(json(view)).toContain('attachment://lp-chart.png');
		expect(view.files.map(file => file.name)).toEqual(['lp-chart.png']);
		expect(json(view)).toContain(`lb:back:${SOLO}:0`);
	});

	it('shows a profile without games or chart', async () => {
		const alice = follow('s1', 'Alice', { tier: 'GOLD', rank: 'II', leaguePoints: 40 });
		const view = await profileScreen('s1', SOLO, alice.id, 0, NOW);
		expect(texts(view).join('\n')).toContain('Aucune partie sur les 30 derniers jours.');
		expect(view.files).toHaveLength(0);
	});

	it('gives the leaderboard back for a player this server does not follow', async () => {
		follow('s1', 'Alice', { tier: 'GOLD', rank: 'II', leaguePoints: 40 });
		upsertServer({ id: 's2', channelId: 'c2', flexToggle: false, tftToggle: false, inhouseToggle: false, lang: 'fr' });
		const other = follow('s2', 'Autre', { tier: 'GOLD', rank: 'I', leaguePoints: 0 });
		const view = await profileScreen('s1', SOLO, other.id, 0, NOW);
		const all = texts(view).join('\n');
		expect(all).toContain('CLASSEMENT');
		expect(all).not.toContain('Autre');
	});

	it.runIf(EXPORTING_EXAMPLES)('exports the example payloads', async () => {
		const names = [['Alice', 'DIAMOND', 'II', 40], ['Bob', 'DIAMOND', 'IV', 10], ['Carol', 'PLATINUM', 'I', 75], ['Dave', 'GOLD', 'II', 20]] as const;
		const accounts = names.map(([name, tier, rank, leaguePoints]) => follow('s1', name, { tier, rank, leaguePoints }));
		const snapshot = (before: number, after: number) => ({ oldTier: 'DIAMOND', oldRank: 'II', oldLP: before, currentTier: 'DIAMOND', currentRank: 'II', currentLP: after }) as never;
		[[10, 30], [30, 18], [18, 40]].forEach(([before, after], index) =>
			saveLeagueGame(accounts[0].id, `EUW1_${index + 1}`, game({ matchId: `EUW1_${index + 1}`, gameEndTimestamp: NOW.getTime() - (10 - index * 3) * DAY, win: after > before }), snapshot(before, after), after - before));
		exportExample('leaderboard', [leaderboardScreen('s1', SOLO, 0, NOW)]);
		const profile = await profileScreen('s1', SOLO, accounts[0].id, 0, NOW);
		exportExample('profile', [profile]);
		exportImage('profile-lp-chart.png', profile.files.length > 0 ? Buffer.from(profile.files[0].attachment as Buffer) : null);
	});
});
