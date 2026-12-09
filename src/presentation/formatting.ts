// Text formatting shared by every Components V2 message. Pure: no Discord, no database.
import type { Account, RankValue } from '../database/types';
import type { GameTranslations } from '../translation/translation';
import { getDisplayRank, isKnownTier, TIER_ORDER } from '../tracking/util';

export const riotIdOf = (account: Pick<Account, 'gameName' | 'tagLine'>): string => `${account.gameName}#${account.tagLine}`;

const NBSP = ' ';
const isFrench = (t: GameTranslations): boolean => t.recap.locale.startsWith('fr');

// 6.666 -> "6,67" (fr) / "6.67" (en); thousands are separated by a no-break space.
export const formatNumber = (t: GameTranslations, value: number, fractionDigits = 0): string =>
	new Intl.NumberFormat(t.recap.locale, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits, useGrouping: true })
		.format(value)
		.replace(/\s/g, NBSP);

// "69 %" (fr) / "69%" (en)
export const formatPercent = (t: GameTranslations, value: number): string =>
	`${formatNumber(t, Math.round(value))}${isFrench(t) ? NBSP : ''}%`;

const MINUS = '−';

// "+26 LP", "−22 LP", "0 LP"
export const formatSignedLP = (t: GameTranslations, lp: number): string =>
	`${lp > 0 ? '+' : lp < 0 ? MINUS : ''}${formatNumber(t, Math.abs(lp))}${NBSP}${t.league}`;

// "Diamant III", "Maître": the division is hidden for Master+.
export const formatTierName = (t: GameTranslations, rank: RankValue): string => {
	const tier = rank.tier.toUpperCase();
	return `${t.tierNames[tier] ?? tier}${getDisplayRank(tier, rank.rank)}`;
};

// "Diamant III 85 LP" — no emoji: the notifications keep the rank discreet.
export const formatRank = (t: GameTranslations, rank: RankValue | null | undefined): string =>
	!rank || !isKnownTier(rank.tier) ? t.unranked : `${formatTierName(t, rank)} ${formatNumber(t, rank.leaguePoints)}${NBSP}${t.league}`;

const DIVISIONS = ['IV', 'III', 'II', 'I'];

// Whether the tier / division went up or down (LP inside a division don't
// count; Master, Grandmaster and Challenger are tiers of their own).
export const getDivisionMove = (before: RankValue, after: RankValue): 'up' | 'down' | null => {
	const tierDelta = TIER_ORDER.indexOf(after.tier.toUpperCase()) - TIER_ORDER.indexOf(before.tier.toUpperCase());
	const delta = tierDelta !== 0 ? tierDelta : DIVISIONS.indexOf(after.rank) - DIVISIONS.indexOf(before.rank);
	return delta > 0 ? 'up' : delta < 0 ? 'down' : null;
};

// "Diamant III 85 LP → Diamant II 11 LP". The start may be unknown
// (placements): only the end is shown. Without an end there is nothing to show.
export const formatRankProgression = (t: GameTranslations, before: RankValue | null | undefined, after: RankValue | null | undefined): string | null => {
	if (!after || !isKnownTier(after.tier)) return null;
	return before && isKnownTier(before.tier) ? `${formatRank(t, before)} → ${formatRank(t, after)}` : formatRank(t, after);
};

// "32 min 18 s"
export const formatGameDuration = (seconds: number): string => {
	const total = Math.max(0, Math.round(seconds));
	return `${Math.floor(total / 60)} min ${(total % 60).toString().padStart(2, '0')} s`;
};

// "2h 38min", "45min"
export const formatPlayTime = (seconds: number): string => {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	return hours > 0 ? `${hours}h ${minutes.toString().padStart(2, '0')}min` : `${minutes}min`;
};

// 🥇 🥈 🥉 then "#4", "#5"...
export const medalOf = (index: number): string => ['🥇', '🥈', '🥉'][index] ?? `#${index + 1}`;

// 31 400 damage -> "31,4 K"
export const formatThousands = (t: GameTranslations, value: number): string => `${formatNumber(t, value / 1000, 1)}${NBSP}K`;

// ---------- Result series ----------

export const WIN_SQUARE = '🟩';
export const LOSS_SQUARE = '🟥';
export const FIRST_PLACE_SQUARE = '🟨';

// One square per League game.
export const leagueSquare = (win: boolean): string => win ? WIN_SQUARE : LOSS_SQUARE;

// One square per TFT game: gold for a first place, green for the Top 4.
export const tftSquare = (placement: number): string =>
	placement === 1 ? FIRST_PLACE_SQUARE : placement <= 4 ? WIN_SQUARE : LOSS_SQUARE;

// The most recent `max` squares, oldest first, and how many earlier games
// are left out (shown as a counter, never dropped silently).
export const lastSquares = (squares: string[], max: number): { shown: string[]; hidden: number } => ({
	shown: squares.slice(-max),
	hidden: Math.max(0, squares.length - max),
});

// "Ahri ×2 · Wukong": the most played names first, at most `limit`.
export const formatCounted = (names: string[], limit: number): string => {
	const counts = new Map<string, number>();
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
	return [...counts]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([name, count]) => count > 1 ? `${name} ×${count}` : name)
		.join(' · ');
};
