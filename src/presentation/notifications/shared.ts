// Pieces shared by the League and TFT notifications, single or grouped.
import { escapeMarkdown } from 'discord.js';
import type { Account, RankValue } from '../../database/types';
import type { GameResult } from '../../tracking/gameResult';
import type { GameInsights } from '../../tracking/insights';
import { isKnownTier } from '../../tracking/util';
import type { GameTranslations } from '../../translation/translation';
import { formatRankProgression, formatSignedLP, formatTierName, getDivisionMove, riotIdOf } from '../formatting';

// Riot IDs are user input: keep their characters from becoming markdown.
export const safeRiotId = (account: Pick<Account, 'gameName' | 'tagLine'>): string => escapeMarkdown(riotIdOf(account));

// "# +26 LP": the number the notification is about. Null when unknown
// (placements) — never an invented "+0 LP".
export const lpHeading = (t: GameTranslations, result: GameResult): string | null =>
	result.lpChange === null ? null : `# ${formatSignedLP(t, result.lpChange)}`;

// "-# Diamant III 85 LP → Diamant II 11 LP": discreet, no emoji, no emblem.
export const rankSubtext = (t: GameTranslations, result: GameResult): string | null => {
	const progression = formatRankProgression(t, result.previousRank, result.rank);
	return progression ? `-# ${progression}` : null;
};

export type RankMove = { kind: 'promotion' | 'demotion'; rank: RankValue } | null;

// A promotion / demotion only when the division or the tier really changed.
export const rankMoveOf = (result: GameResult): RankMove => {
	const { previousRank, rank } = result;
	if (!previousRank || !rank || !isKnownTier(previousRank.tier) || !isKnownTier(rank.tier)) return null;
	const move = getDivisionMove(previousRank, rank);
	return move === null ? null : { kind: move === 'up' ? 'promotion' : 'demotion', rank };
};

// The lines under the stats: promotion / demotion (with the record when it
// is one), then a streak. Two lines at most, so a notification stays short.
export const insightLines = (t: GameTranslations, result: GameResult, insights: GameInsights | undefined, tft: boolean): string[] => {
	const { insights: text } = t.ui;
	const lines: string[] = [];
	const move = rankMoveOf(result);
	const record = insights?.newRecord === true;
	if (move) {
		const label = move.kind === 'promotion' ? text.promotion(formatTierName(t, move.rank)) : text.demotion(formatTierName(t, move.rank));
		lines.push(`**${label}${record && move.kind === 'promotion' ? ` ${text.recordSuffix}` : ''}**`);
	} else if (record) {
		lines.push(`**${text.newRecord}**`);
	}
	const streak = insights?.streak;
	if (streak) {
		const label = streak.kind === 'win' ? text.winStreak(streak.count, tft)
			: streak.kind === 'loss' ? text.lossStreak(streak.count, tft)
				: text.lossStreakEnded(streak.count, tft);
		lines.push(`**${label}**`);
	}
	return lines.slice(0, 2);
};

// One quoted, italic line per custom message.
export const quoteLines = (customMessage: string | undefined): string[] =>
	(customMessage ?? '').split('\n').map(line => line.trim()).filter(line => line !== '').map(line => `*${line}*`);

