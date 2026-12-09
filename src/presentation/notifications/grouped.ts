// One notification for several tracked players of the same game on a server:
// "Victoire d'équipe" for friends on the same winning side, "Équipes adverses"
// when they faced each other (inhouses), a plain title in TFT where there is
// no collective result.
import type { Account } from '../../database/types';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../../riot';
import type { NameResolver } from '../../riot/ddragon';
import type { GameResult } from '../../tracking/gameResult';
import type { GameInsights } from '../../tracking/insights';
import { isUnrankedQueue } from '../../tracking/GameQueueType';
import { type GameTranslations, getTranslations } from '../../translation/translation';
import { RESULT_COLORS } from '../colors';
import { type Child, linkRow, type MessageView, text, textWithThumbnail } from '../components/v2';
import { type Unit, packPlans } from '../components/pack';
import { formatSignedLP } from '../formatting';
import { leagueMatchUrl, tftMatchUrl } from '../links';
import { leagueStatsLines, queueAccent, type LeagueMessageAssets } from './leagueMatch';
import { insightLines, quoteLines, rankSubtext, safeRiotId } from './shared';
import { tftAccent, tftStatsLines } from './tftMatch';

export interface GroupedLeagueEntry {
	account: Account;
	game: PlayerLeagueGameInfo;
	result: GameResult;
	assets: LeagueMessageAssets;
	insights?: GameInsights;
}

export interface GroupedTFTEntry {
	account: Account;
	game: PlayerTFTGameInfo;
	result: GameResult;
	insights?: GameInsights;
}

const lpPart = (t: GameTranslations, result: GameResult): string | null =>
	result.lpChange === null ? null : `**${formatSignedLP(t, result.lpChange)}**`;

const joinParts = (...parts: Array<string | null>): string => parts.filter(part => part !== null).join(' · ');

const remarksOf = (lines: string[]): Child[] => {
	const remarks = text(...lines);
	return remarks ? [remarks] : [];
};

const regionsOf = (entries: ReadonlyArray<{ account: Account }>): string =>
	[...new Set(entries.map(entry => entry.account.region))].join(' / ');

export const buildGroupedLeagueView = (entries: readonly GroupedLeagueEntry[], matchId: string, lang: string): MessageView[] => {
	const t = getTranslations(lang);
	const wins = entries.filter(entry => entry.game.win).length;
	const sameSide = wins === 0 || wins === entries.length;
	// Winners first, the order of arrival kept inside each side.
	const ordered = [...entries].sort((a, b) => Number(b.game.win) - Number(a.game.win));
	const first = ordered[0];
	const { queueType } = first.game;

	const title = !sameSide ? t.ui.grouped.opposingTeams : wins > 0 ? t.ui.grouped.teamVictory : t.ui.grouped.teamDefeat;
	const accent = !sameSide ? queueAccent(queueType) : wins > 0 ? RESULT_COLORS.win : RESULT_COLORS.loss;
	const unranked = isUnrankedQueue(queueType);

	const players: Unit[] = ordered.map(({ account, game, result, assets, insights }) => {
		const stats = leagueStatsLines(t, lang, game);
		const headline = textWithThumbnail([
			`### ${safeRiotId(account)}`,
			// With mixed sides each player needs their own result.
			joinParts(sameSide ? assets.championName : t.ui.league.resultOn(game.win, assets.championName), unranked ? null : lpPart(t, result)),
			unranked ? null : rankSubtext(t, result),
			stats[0],
		].filter(line => line !== null && line !== '').join('\n'), assets.thumbnailUrl, assets.championName);
		return { children: [headline, ...remarksOf([...insightLines(t, result, insights, false), ...quoteLines(game.customMessage)])] };
	});

	return packPlans([{
		accent,
		header: { children: [text(`**${t.ui.queueTag[queueType]} · ${regionsOf(entries)}**`, `## ${title}`, `-# ${t.ui.grouped.players(entries.length)}`)!] },
		units: players,
		continuation: { children: [text(`-# ${t.ui.queueTag[queueType]} · ${title}`)!] },
		footer: { children: [linkRow({ label: t.ui.buttons.viewMatch, url: leagueMatchUrl(first.account, matchId, first.game.participantNumber) })!] },
	}]);
};

export const buildGroupedTFTView = (entries: readonly GroupedTFTEntry[], matchId: string, lang: string, traitName: NameResolver = raw => raw): MessageView[] => {
	const t = getTranslations(lang);
	const ordered = [...entries].sort((a, b) => a.game.placement - b.game.placement);
	const first = ordered[0];
	const { queueType } = first.game;

	const players: Unit[] = ordered.map(({ account, game, result, insights }) => {
		const stats = tftStatsLines(t, game);
		const traits = game.mainTraits.length > 0 ? game.mainTraits.map(traitName).join(' · ') : null;
		const headline = textWithThumbnail([
			`### ${safeRiotId(account)}`,
			joinParts(`**${t.ui.tft.top(game.placement)}**`, lpPart(t, result)),
			rankSubtext(t, result),
			stats[0],
			traits,
		].filter(line => line !== null && line !== '').join('\n'), game.littleLegendIconUrl || null);
		return { children: [headline, ...remarksOf([...insightLines(t, result, insights, true), ...quoteLines(game.customMessage)])] };
	});

	return packPlans([{
		accent: tftAccent(first.game.placement),
		header: { children: [text(`**${t.ui.queueTag[queueType]} · ${regionsOf(entries)}**`, `## ${t.ui.grouped.tftTitle}`, `-# ${t.ui.grouped.players(entries.length)}`)!] },
		units: players,
		continuation: { children: [text(`-# ${t.ui.queueTag[queueType]} · ${t.ui.grouped.tftTitle}`)!] },
		footer: { children: [linkRow({ label: t.ui.buttons.viewMatch, url: tftMatchUrl(first.account, matchId) })!] },
	}]);
};
