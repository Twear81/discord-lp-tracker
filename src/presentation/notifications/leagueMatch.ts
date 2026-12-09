// End-of-game notification of a League of Legends game (single player).
import type { Account } from '../../database/types';
import type { PlayerLeagueGameInfo } from '../../riot';
import { getTeamRankLabelFromPosition } from '../../riot/matchStats';
import type { GameResult } from '../../tracking/gameResult';
import { type GameInsights } from '../../tracking/insights';
import { isUnrankedQueue } from '../../tracking/GameQueueType';
import { type GameTranslations, getTranslations } from '../../translation/translation';
import { QUEUE_COLORS, RESULT_COLORS } from '../colors';
import { type Child, containerOf, divider, linkRow, type MessageView, text, textWithThumbnail } from '../components/v2';
import { formatGameDuration, formatNumber, formatThousands } from '../formatting';
import { dpmProfileUrl, leagueMatchUrl } from '../links';
import { insightLines, lpHeading, quoteLines, rankSubtext, safeRiotId } from './shared';

export interface LeagueMessageAssets {
	// Display name in the server's language (falls back to Riot's championName).
	championName: string;
	thumbnailUrl: string | null;
}

export interface LeagueMatchInput {
	account: Account;
	game: PlayerLeagueGameInfo;
	result: GameResult;
	matchId: string;
	lang: string;
	assets: LeagueMessageAssets;
	insights?: GameInsights;
}

// "12 / 3 / 8 · 6,67 KDA", the score and its team rank, farm, damage: the
// stats every League notification shows, whatever its layout.
export const leagueStatsLines = (t: GameTranslations, lang: string, game: PlayerLeagueGameInfo): string[] => {
	const minutes = Math.max(game.gameDurationSeconds / 60, 1 / 60);
	const kdaRatio = (game.kills + game.assists) / Math.max(game.deaths, 1);
	const teamRank = game.teamRankPosition !== null ? getTeamRankLabelFromPosition(game.teamRankPosition, lang) : null;
	return [
		t.ui.league.kda(`${game.kills} / ${game.deaths} / ${game.assists}`, formatNumber(t, kdaRatio, 2)),
		t.ui.league.score(formatNumber(t, game.scoreRating, 2), teamRank),
		t.ui.league.farm(formatNumber(t, game.totalCS / minutes, 1), formatNumber(t, game.visionScore / minutes, 2)),
		t.ui.league.damage(formatThousands(t, game.damage), formatNumber(t, Math.round(game.damage / minutes))),
	];
};

export const buildLeagueMatchView = ({ account, game, result, matchId, lang, assets, insights }: LeagueMatchInput): MessageView => {
	const t = getTranslations(lang);
	const unranked = isUnrankedQueue(game.queueType);

	const headline: Child = textWithThumbnail([
		`**${t.ui.queueTag[game.queueType]} · ${account.region}**`,
		`## ${safeRiotId(account)}`,
		`**${t.ui.league.resultOn(game.win, assets.championName)}**`,
		// Unranked queues (inhouses): no LP nor rank to show.
		unranked ? null : lpHeading(t, result),
		unranked ? null : rankSubtext(t, result),
	].filter(line => line !== null).join('\n'), assets.thumbnailUrl, assets.championName);

	const remarks = text(...insightLines(t, result, insights, false), ...quoteLines(game.customMessage));

	const container = containerOf(game.win ? RESULT_COLORS.win : RESULT_COLORS.loss, [
		headline,
		divider(),
		text(...leagueStatsLines(t, lang, game), formatGameDuration(game.gameDurationSeconds)),
		remarks ? divider() : null,
		remarks,
		linkRow(
			{ label: t.ui.buttons.dpmProfile, url: dpmProfileUrl(account) },
			{ label: t.ui.buttons.viewMatch, url: leagueMatchUrl(account, matchId, game.participantNumber) },
		),
	]);
	return { components: [container], files: [] };
};

// Accent of a queue when a layout has no result color (grouped, mixed results).
export const queueAccent = (queueType: PlayerLeagueGameInfo['queueType']): number => QUEUE_COLORS[queueType];
