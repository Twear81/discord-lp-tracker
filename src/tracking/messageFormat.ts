// Formatting shared by the game result messages, the recaps and /leaderboard.
import type { ColorResolvable } from 'discord.js';
import type { Account, RankValue } from '../database/types';
import { GameQueueType } from './GameQueueType';
import { getDisplayRank, isKnownTier, TIER_ORDER } from './util';
import { type GameTranslations, rankEmojis } from '../translation/translation';

// One accent color per queue type.
export const QUEUE_COLORS: Record<GameQueueType, ColorResolvable> = {
	[GameQueueType.RANKED_SOLO_5x5]: "#0078D4",
	[GameQueueType.RANKED_FLEX_SR]: "#7247A4",
	[GameQueueType.RANKED_CLASH]: "#E74C3C",
	[GameQueueType.RANKED_5v5]: "#2ECC71",
	[GameQueueType.RANKED_TFT]: "#1DB954",
	[GameQueueType.RANKED_TFT_DOUBLE_UP]: "#FFC72C",
	[GameQueueType.INHOUSE]: "#E67E22",
};

export const riotIdOf = (account: Account): string => `${account.gameName}#${account.tagLine}`;

// "+22 LP", "-18 LP", "0 LP"
export const formatSignedLP = (t: GameTranslations, lp: number): string => `${lp > 0 ? '+' : ''}${lp} ${t.league}`;

export const lpTrendEmoji = (lp: number): string => lp > 0 ? '📈' : lp < 0 ? '📉' : '➡️';

// "🟨 Or II · 62 LP", in the server's language.
export const formatRankLine = (t: GameTranslations, rank: RankValue | null | undefined): string => {
	if (!rank || !isKnownTier(rank.tier)) return t.unranked;
	const tier = rank.tier.toUpperCase();
	return `${rankEmojis[tier]} ${t.tierNames[tier] ?? tier}${getDisplayRank(tier, rank.rank)} · ${rank.leaguePoints} ${t.league}`;
};

const DIVISIONS = ['IV', 'III', 'II', 'I'];

// Whether the tier / division went up or down (LP inside a division don't
// count; Master, Grandmaster and Challenger are tiers of their own).
export const getDivisionMove = (before: RankValue, after: RankValue): 'up' | 'down' | null => {
	const tierDelta = TIER_ORDER.indexOf(after.tier.toUpperCase()) - TIER_ORDER.indexOf(before.tier.toUpperCase());
	const delta = tierDelta !== 0 ? tierDelta : DIVISIONS.indexOf(after.rank) - DIVISIONS.indexOf(before.rank);
	return delta > 0 ? 'up' : delta < 0 ? 'down' : null;
};

// "🟨 Or III · 40 LP ➡️ 🟨 Or II · 62 LP 🎉". The start may be unknown
// (placements); without an end there is nothing to show.
export const formatRankProgression = (t: GameTranslations, before: RankValue | null | undefined, after: RankValue | null | undefined): string | null => {
	if (!after || !isKnownTier(after.tier)) return null;
	const hasBefore = before != null && isKnownTier(before.tier);
	const move = hasBefore ? getDivisionMove(before, after) : null;
	const marker = move === 'up' ? ' 🎉' : move === 'down' ? ' ⬇️' : '';
	return `${hasBefore ? formatRankLine(t, before) : t.unranked} ➡️ ${formatRankLine(t, after)}${marker}`;
};

// "2h 05min", "45min"
export const formatPlayTime = (seconds: number): string => {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	return hours > 0 ? `${hours}h ${minutes.toString().padStart(2, '0')}min` : `${minutes}min`;
};

// 🥇 🥈 🥉 then "#4", "#5"...
export const medalOf = (index: number): string => ['🥇', '🥈', '🥉'][index] ?? `#${index + 1}`;

// Discord rejects a field value longer than 1024 characters.
const MAX_FIELD_VALUE_LENGTH = 1024;
export const clampFieldValue = (value: string): string =>
	value.length <= MAX_FIELD_VALUE_LENGTH ? value : `${value.slice(0, MAX_FIELD_VALUE_LENGTH - 1)}…`;
