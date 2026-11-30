import { describe, expect, it, vi } from 'vitest';
import { GameQueueType } from './GameQueueType';
import type { Account } from '../database/types';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import { buildLeagueGameResultMessage, buildTFTGameResultMessage } from './gameResultMessage';
import { formatRankLine } from './messageFormat';
import { getTranslations } from '../translation/translation';

vi.mock('../riot/ddragon', () => ({ getChampionInfo: vi.fn(), getChampionIconUrl: vi.fn() }));

const account: Account = {
	id: 1, puuid: 'p1', tftPuuid: 'tft-p1', region: 'EUW', gameName: 'Le Joueur', tagLine: 'EUW',
	lastLeagueMatchId: null, lastTftMatchId: null,
} as Account;

const leagueGame: PlayerLeagueGameInfo = {
	matchId: 'EUW1_42', gameEndTimestamp: Date.UTC(2026, 10, 29, 20, 0), gameDurationSeconds: 30 * 60,
	totalCS: 240, assists: 8, deaths: 3, kills: 12, damage: 27_000, visionScore: 36, pings: 10,
	scoreRating: 8.4, teamRankPosition: 0, championId: 62, championName: 'MonkeyKing', participantNumber: 3,
	win: true, queueType: GameQueueType.RANKED_SOLO_5x5, customMessage: undefined,
};

const tftGame = {
	gameEndTimestamp: Date.UTC(2026, 10, 29, 20, 0), gameDurationSeconds: 35 * 60, littleLegendIconUrl: '',
	placement: 1, mainTraits: ['Bruiser', 'Sniper'], level: 9, roundEliminated: '6-5', playersEliminated: 3,
	totalDamageToPlayers: 150, goldLeft: 4, participantNumber: 2, traits: [], units: [], win: true,
	queueType: GameQueueType.RANKED_TFT, customMessage: undefined,
} satisfies PlayerTFTGameInfo;

const gold = { tier: 'GOLD', rank: 'II', leaguePoints: 62 };

describe('formatRankLine', () => {
	it('translates the tier', () => {
		expect(formatRankLine(getTranslations('fr'), gold)).toBe('🟨 Or II · 62 LP');
		expect(formatRankLine(getTranslations('en'), gold)).toBe('🟨 Gold II · 62 LP');
	});

	it('hides the division of Master+ tiers', () => {
		expect(formatRankLine(getTranslations('fr'), { tier: 'GRANDMASTER', rank: 'I', leaguePoints: 520 })).toBe('🔴 Grand Maître · 520 LP');
	});

	it('shows unranked without a rank', () => {
		expect(formatRankLine(getTranslations('fr'), null)).toBe('Non classé');
	});
});

describe('buildLeagueGameResultMessage', () => {
	const assets = { championName: 'Wukong', thumbnailUrl: 'https://example.test/wukong.png' };

	it('puts the result, champion and LP up front', () => {
		const { content, embed } = buildLeagueGameResultMessage(account, leagueGame, { rank: gold, lpChange: 22 }, 'EUW1_42', 'fr', assets);
		expect(content).toBe('**Le Joueur#EUW** — Victoire en Solo/Duo (+22 LP)');
		expect(embed.data.title).toBe('✅ Victoire · Wukong');
		expect(embed.data.description).toBe('**+22 LP** · 🟨 Or II · 62 LP');
		expect(embed.data.url).toBe('https://www.leagueofgraphs.com/match/euw/42#participant3');
		expect(embed.data.author?.url).toBe('https://dpm.lol/Le%20Joueur-EUW');
		expect(embed.data.footer?.text).toBe('Solo/Duo');
		expect(embed.data.timestamp).toBe(new Date(leagueGame.gameEndTimestamp).toISOString());
		expect(embed.data.fields?.map(field => field.value)).toEqual(['12/3/8 (6.67)', '8.40 · 🥇 MVP', '30:00', '8.0', '27.0K (900/min)', '1.20']);
	});

	it('does not invent an LP change when it is unknown', () => {
		const { content, embed } = buildLeagueGameResultMessage(account, { ...leagueGame, win: false }, { rank: null, lpChange: null }, 'EUW1_42', 'en', assets);
		expect(content).toBe('**Le Joueur#EUW** — Defeat in Solo/Duo');
		expect(embed.data.description).toBe('Unranked');
	});

	it('shows no LP nor rank for an inhouse', () => {
		const { content, embed } = buildLeagueGameResultMessage(account, { ...leagueGame, queueType: GameQueueType.INHOUSE }, { rank: null, lpChange: null }, 'EUW1_42', 'fr', assets);
		expect(content).toBe('**Le Joueur#EUW** — Victoire en Inhouse');
		expect(embed.data.description).toBeUndefined();
		expect(embed.data.footer?.text).toBe('Inhouse');
	});

	it('closes the embed with the custom messages, one quoted line each', () => {
		const { embed } = buildLeagueGameResultMessage(account, { ...leagueGame, customMessage: 'Un massacre !\nMVP' }, { rank: gold, lpChange: -18 }, 'EUW1_42', 'fr', assets);
		expect(embed.data.description).toBe('**-18 LP** · 🟨 Or II · 62 LP');
		expect(embed.data.fields?.at(-1)).toEqual({ name: '\u200b', value: '> *Un massacre !*\n> *MVP*' });
	});
});

describe('buildTFTGameResultMessage', () => {
	it('titles the message with the placement', () => {
		const { content, embed } = buildTFTGameResultMessage(account, tftGame, { rank: gold, lpChange: 40 }, 'EUW1_7', 'en');
		expect(content).toBe('**Le Joueur#EUW** — 1st place in Ranked TFT (+40 LP)');
		expect(embed.data.title).toBe('🥇 1st place');
		expect(embed.data.thumbnail).toBeUndefined();
		expect(embed.data.fields?.at(-1)).toEqual({ name: '✨ Main Traits', value: '**Bruiser, Sniper**' });
	});

	it('puts the custom messages after the traits', () => {
		const { embed } = buildTFTGameResultMessage(account, { ...tftGame, customMessage: 'Top 1, propre 🏆' }, { rank: gold, lpChange: 40 }, 'EUW1_7', 'fr');
		expect(embed.data.fields?.at(-2)?.name).toBe('✨ Traits Principaux');
		expect(embed.data.fields?.at(-1)?.value).toBe('> *Top 1, propre 🏆*');
	});
});
