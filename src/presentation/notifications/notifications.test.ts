import { describe, expect, it } from 'vitest';
import type { Account } from '../../database/types';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../../riot';
import { GameQueueType } from '../../tracking/GameQueueType';
import { V2_LIMITS } from '../components/limits';
import { EXPORTING_EXAMPLES, exportExample, viewAccent, viewLinks, viewMeasure, viewTexts } from '../inspect';
import { buildLeagueMatchView } from './leagueMatch';
import { buildTFTMatchView } from './tftMatch';

const account: Account = {
	id: 1, puuid: 'p1', tftPuuid: 'tft-p1', region: 'EUW', gameName: 'Le Joueur', tagLine: 'EUW',
	lastLeagueMatchId: null, lastTftMatchId: null,
};

const leagueGame: PlayerLeagueGameInfo = {
	matchId: 'EUW1_42', gameEndTimestamp: Date.UTC(2026, 10, 29, 20, 0), gameDurationSeconds: 30 * 60 + 18,
	totalCS: 240, assists: 8, deaths: 3, kills: 12, damage: 27_000, visionScore: 36, pings: 10,
	scoreRating: 8.94, teamRankPosition: 0, championId: 103, championName: 'Ahri', participantNumber: 3,
	win: true, queueType: GameQueueType.RANKED_SOLO_5x5, customMessage: undefined,
};

const tftGame = {
	gameEndTimestamp: Date.UTC(2026, 10, 29, 20, 0), gameDurationSeconds: 38 * 60 + 42, littleLegendIconUrl: 'https://example.test/legend.png',
	placement: 1, mainTraits: ['Arcanist', 'Bastion'], level: 9, roundEliminated: '6-5', playersEliminated: 3,
	totalDamageToPlayers: 184, goldLeft: 12, participantNumber: 2, traits: [], units: [], win: true,
	queueType: GameQueueType.RANKED_TFT, customMessage: undefined,
} satisfies PlayerTFTGameInfo;

const dia3 = { tier: 'DIAMOND', rank: 'III', leaguePoints: 85 };
const dia2 = { tier: 'DIAMOND', rank: 'II', leaguePoints: 11 };
const assets = { championName: 'Ahri', thumbnailUrl: 'https://example.test/ahri.png' };

const league = (overrides: Partial<Parameters<typeof buildLeagueMatchView>[0]> = {}) =>
	buildLeagueMatchView({ account, game: leagueGame, result: { previousRank: dia3, rank: dia2, lpChange: 26 }, matchId: 'EUW1_42', lang: 'fr', assets, ...overrides });

describe('buildLeagueMatchView', () => {
	it('puts the result and the LP up front, the rank progression in discreet text', () => {
		const [header, stats] = viewTexts(league());
		expect(header).toBe([
			'**RANKED SOLO/DUO · EUW**',
			'## Le Joueur\\#EUW'.replace('\\#', '#'),
			'**Victoire sur Ahri**',
			'# +26 LP',
			'-# Diamant III 85 LP → Diamant II 11 LP',
		].join('\n'));
		expect(stats).toBe([
			'**12 / 3 / 8** · 6,67 KDA',
			'**Score : 8,94 · 🥇 MVP**',
			'7,9 CS/min · 1,19 vision/min',
			'27,0 K dégâts · 891 dégâts/min',
			'30 min 18 s',
		].join('\n'));
	});

	it('uses green for a win, red for a loss', () => {
		expect(viewAccent(league())).toBe(0x2ecc71);
		expect(viewAccent(league({ game: { ...leagueGame, win: false } }))).toBe(0xe74c3c);
	});

	it('shows a promotion only when the division changed', () => {
		const promoted = viewTexts(league({ result: { previousRank: dia3, rank: dia2, lpChange: 26 } })).join('\n');
		expect(promoted).toContain('**Promotion en Diamant II !**');
		const sameDivision = viewTexts(league({ result: { previousRank: dia2, rank: { ...dia2, leaguePoints: 40 }, lpChange: 29 } })).join('\n');
		expect(sameDivision).not.toContain('Promotion');
		const demoted = viewTexts(league({ result: { previousRank: dia2, rank: dia3, lpChange: -26 } })).join('\n');
		expect(demoted).toContain('**Rétrogradation en Diamant III**');
		expect(demoted).toContain('# −26 LP');
	});

	it('never repeats the progression nor shows a rank emblem', () => {
		const view = league();
		const text = viewTexts(view).join('\n');
		expect(text.match(/Diamant II 11/g)).toHaveLength(1);
		expect(JSON.stringify(view.components.map(component => component.toJSON()))).not.toContain('ranked-emblem');
	});

	it('shows a plain 0 LP change and no heading when the change is unknown', () => {
		expect(viewTexts(league({ result: { previousRank: dia2, rank: dia2, lpChange: 0 } }))[0]).toContain('# 0 LP');
		const unknown = viewTexts(league({ result: { previousRank: null, rank: null, lpChange: null } }))[0];
		expect(unknown).toBe('**RANKED SOLO/DUO · EUW**\n## Le Joueur#EUW\n**Victoire sur Ahri**');
	});

	it('shows only the current rank when the previous one is unknown', () => {
		expect(viewTexts(league({ result: { previousRank: null, rank: dia2, lpChange: null } }))[0]).toContain('-# Diamant II 11 LP');
	});

	it('shows no LP nor rank for an inhouse', () => {
		const header = viewTexts(league({ game: { ...leagueGame, queueType: GameQueueType.INHOUSE }, result: { previousRank: null, rank: null, lpChange: null } }))[0];
		expect(header).toBe('**INHOUSE · EUW**\n## Le Joueur#EUW\n**Victoire sur Ahri**');
	});

	it('adds the custom messages as italic lines, after a separator', () => {
		const texts = viewTexts(league({ game: { ...leagueGame, customMessage: 'Un massacre !\nMVP' } }));
		expect(texts.at(-1)).toContain('**Promotion en Diamant II !**\n*Un massacre !*\n*MVP*');
	});

	it('links to the DPM profile and the match', () => {
		expect(viewLinks(league())).toEqual([
			{ label: 'Profil DPM', url: 'https://dpm.lol/Le%20Joueur-EUW' },
			{ label: 'Voir la partie', url: 'https://www.leagueofgraphs.com/match/euw/42#participant3' },
		]);
	});

	it('translates to English and falls back to text without a portrait', () => {
		const view = league({ lang: 'en', assets: { championName: 'Ahri', thumbnailUrl: null } });
		expect(viewTexts(view)[0]).toContain('**Victory on Ahri**');
		expect(JSON.stringify(view.components[0].toJSON())).not.toContain('"type":11');
		expect(viewTexts(view)[1]).toContain('6.67 KDA');
	});

	it('stays within the Components V2 limits, even with every optional block', () => {
		const view = league({
			game: { ...leagueGame, customMessage: 'a\nb\nc' },
			insights: { newRecord: true, streak: { kind: 'win', count: 5 } },
		});
		const { components, chars } = viewMeasure(view);
		expect(components).toBeLessThanOrEqual(V2_LIMITS.components);
		expect(chars).toBeLessThanOrEqual(V2_LIMITS.textChars);
	});

	it('escapes Riot IDs so they cannot format the message', () => {
		const view = league({ account: { ...account, gameName: '*Bold_Guy*' } });
		expect(viewTexts(view)[0]).toContain('## \\*Bold\\_Guy\\*#EUW');
	});
});

describe('buildTFTMatchView', () => {
	const tft = (overrides: Partial<Parameters<typeof buildTFTMatchView>[0]> = {}) =>
		buildTFTMatchView({ account, game: tftGame, result: { previousRank: { tier: 'MASTER', rank: 'I', leaguePoints: 144 }, rank: { tier: 'MASTER', rank: 'I', leaguePoints: 186 }, lpChange: 42 }, matchId: 'EUW1_7', lang: 'fr', ...overrides });

	it('shows the placement, LP, progression, stats and traits', () => {
		const texts = viewTexts(tft());
		expect(texts[0]).toBe([
			'**RANKED TFT · EUW**', '## Le Joueur#EUW', '**Top 1**', '# +42 LP', '-# Maître 144 LP → Maître 186 LP',
		].join('\n'));
		expect(texts[1]).toBe([
			'**Niveau 9 · 3 joueurs éliminés**', '184 dégâts aux joueurs · 12 PO restantes', '38 min 42 s · Round 6-5',
		].join('\n'));
		expect(texts[2]).toBe('**Composition principale**\nArcanist · Bastion');
	});

	it('uses gold for a first place, green for the Top 4 and red for the Bottom 4', () => {
		expect(viewAccent(tft())).toBe(0xffd700);
		expect(viewAccent(tft({ game: { ...tftGame, placement: 3 } }))).toBe(0x1db954);
		expect(viewAccent(tft({ game: { ...tftGame, placement: 4 } }))).toBe(0x1db954);
		expect(viewAccent(tft({ game: { ...tftGame, placement: 5 } }))).toBe(0xe74c3c);
	});

	it('resolves trait names and links to LoLChess and the match', () => {
		const view = tft({ traitName: raw => raw === 'Arcanist' ? 'Arcaniste' : raw });
		expect(viewTexts(view)[2]).toContain('Arcaniste · Bastion');
		expect(viewLinks(view).map(link => link.url)).toEqual([
			'https://lolchess.gg/profile/euw/Le%20Joueur-EUW',
			'https://www.leagueofgraphs.com/tft/match/euw/7',
		]);
	});

	it('shows no LP heading for placements, and handles a Double Up game', () => {
		const view = tft({ game: { ...tftGame, queueType: GameQueueType.RANKED_TFT_DOUBLE_UP, littleLegendIconUrl: '' }, result: { previousRank: null, rank: null, lpChange: null }, lang: 'en' });
		expect(viewTexts(view)[0]).toBe('**TFT DOUBLE UP · EUW**\n## Le Joueur#EUW\n**Top 1**');
		expect(viewTexts(view)[1]).toContain('12 gold left');
	});

	it('puts the custom messages after the traits', () => {
		const texts = viewTexts(tft({ game: { ...tftGame, customMessage: 'Top 1, propre 🏆' } }));
		expect(texts.at(-1)).toBe('*Top 1, propre 🏆*');
	});
});

it.runIf(EXPORTING_EXAMPLES)('exports the example payloads', () => {
	exportExample('notification-league-victory', [league()]);
	exportExample('notification-league-defeat', [league({ game: { ...leagueGame, win: false, customMessage: 'Une défaite honorable.' }, result: { previousRank: dia2, rank: dia3, lpChange: -19 } })]);
	exportExample('notification-tft-top1', [buildTFTMatchView({ account, game: tftGame, result: { previousRank: dia3, rank: dia2, lpChange: 31 }, matchId: 'EUW1_77', lang: 'fr' })]);
});
