import { describe, expect, it } from 'vitest';
import type { Account } from '../../database/types';
import type { PlayerLeagueGameInfo } from '../../riot';
import { GameQueueType } from '../../tracking/GameQueueType';
import { V2_LIMITS } from '../components/limits';
import { EXPORTING_EXAMPLES, exportExample, viewAccent, viewMeasure, viewTexts } from '../inspect';
import { buildGroupedLeagueView, buildGroupedTFTView } from './grouped';

const plain = (value: string): string => value.replace(/\u00a0/g, ' ');
const accountOf = (id: number, name: string): Account => ({
	id, puuid: `p${id}`, tftPuuid: `t${id}`, region: 'EUW', gameName: name, tagLine: 'EUW', lastLeagueMatchId: null, lastTftMatchId: null,
});

const leagueGame = (win: boolean, overrides: Partial<PlayerLeagueGameInfo> = {}): PlayerLeagueGameInfo => ({
	matchId: 'EUW1_42', gameEndTimestamp: 0, gameDurationSeconds: 1800, totalCS: 200, assists: 8, deaths: 3, kills: 12, damage: 27_000,
	visionScore: 30, pings: 5, scoreRating: 8.1, teamRankPosition: 1, championId: 103, championName: 'Ahri', participantNumber: 3,
	win, queueType: GameQueueType.RANKED_FLEX_SR, customMessage: undefined, ...overrides,
});
const assets = { championName: 'Ahri', thumbnailUrl: 'https://example.test/ahri.png' };
const gold = { tier: 'GOLD', rank: 'II', leaguePoints: 40 };
const gold2 = { tier: 'GOLD', rank: 'II', leaguePoints: 62 };

const entry = (id: number, name: string, win: boolean, lpChange: number | null = 22) => ({
	account: accountOf(id, name), game: leagueGame(win), assets,
	result: { previousRank: lpChange === null ? null : gold, rank: lpChange === null ? null : gold2, lpChange },
});

const allTexts = (views: ReturnType<typeof buildGroupedLeagueView>) => plain(views.flatMap(view => viewTexts(view)).join('\n'));

const tftEntry = (id: number, name: string, placement: number) => ({
	account: accountOf(id, name),
	game: {
		gameEndTimestamp: 0, gameDurationSeconds: 2000, littleLegendIconUrl: 'https://example.test/l.png', placement, mainTraits: ['Arcanist'],
		level: 8, roundEliminated: '6-1', playersEliminated: 2, totalDamageToPlayers: 100, goldLeft: 3, participantNumber: 1, traits: [], units: [],
		win: placement <= 4, queueType: GameQueueType.RANKED_TFT, customMessage: undefined,
	},
	result: { previousRank: null, rank: null, lpChange: null },
});

describe('buildGroupedLeagueView', () => {
	it('announces a team victory once for friends on the winning side', () => {
		const views = buildGroupedLeagueView([entry(1, 'Alice', true), entry(2, 'Bob', true, 18)], 'EUW1_42', 'fr');
		expect(views).toHaveLength(1);
		const text = allTexts(views);
		expect(text).toContain('## Victoire d\'équipe');
		expect(text).toContain('2 joueurs suivis');
		expect(text).toContain('Alice#EUW');
		expect(text).toContain('+22 LP');
		expect(text).toContain('+18 LP');
		expect(viewAccent(views[0])).toBe(0x2ecc71);
	});

	it('shows each side when tracked players faced each other', () => {
		const views = buildGroupedLeagueView([entry(1, 'Alice', false), entry(2, 'Bob', true)], 'EUW1_42', 'fr');
		const text = allTexts(views);
		expect(text).toContain('## Équipes adverses');
		expect(text).toContain('Victoire sur Ahri');
		expect(text).toContain('Défaite sur Ahri');
		// Winners first.
		expect(text.indexOf('Bob')).toBeLessThan(text.indexOf('Alice'));
		expect(viewAccent(views[0])).not.toBe(0x2ecc71);
	});

	it('never invents an LP value', () => {
		const text = allTexts(buildGroupedLeagueView([entry(1, 'Alice', true, null), entry(2, 'Bob', true, null)], 'EUW1_42', 'en'));
		expect(text).not.toContain('LP');
		expect(text).toContain('Team victory');
	});

	it('stays within the Components V2 limits with a full lobby, in as few messages as needed', () => {
		const entries = Array.from({ length: 10 }, (_, index) => entry(index + 1, `Player${index + 1}`, true));
		const views = buildGroupedLeagueView(entries, 'EUW1_42', 'fr');
		for (const view of views) {
			const { components, chars } = viewMeasure(view);
			expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
			expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
		}
		const text = allTexts(views);
		for (let index = 1; index <= 10; index++) expect(text).toContain(`Player${index}#EUW`);
	});
});

describe('buildGroupedTFTView', () => {
	it('has no collective result: a neutral title, players by placement, the best placement sets the color', () => {
		const views = buildGroupedTFTView([tftEntry(1, 'Alice', 6), tftEntry(2, 'Bob', 1)], 'EUW1_42', 'fr');
		const text = plain(views.flatMap(view => viewTexts(view)).join('\n'));
		expect(text).toContain('## Même partie');
		expect(text).not.toContain("Victoire d'équipe");
		expect(text.indexOf('Bob')).toBeLessThan(text.indexOf('Alice'));
		expect(text).toContain('Top 1');
		expect(text).toContain('Top 6');
		expect(viewAccent(views[0])).toBe(0xffd700);
	});
});

it.runIf(EXPORTING_EXAMPLES)('exports the example payloads', () => {
	exportExample('notification-tft-grouped', buildGroupedTFTView([tftEntry(1, 'Alice', 6), tftEntry(2, 'Bob', 1), tftEntry(3, 'Carol', 3)], 'EUW1_77', 'fr'));
	exportExample('notification-league-grouped-victory', buildGroupedLeagueView([entry(1, 'Alice', true), entry(2, 'Bob', true, 18), entry(3, 'Carol', true, null)], 'EUW1_42', 'fr'));
	exportExample('notification-league-grouped-opposing', buildGroupedLeagueView([entry(1, 'Alice', false), entry(2, 'Bob', true)], 'EUW1_42', 'fr'));
});
