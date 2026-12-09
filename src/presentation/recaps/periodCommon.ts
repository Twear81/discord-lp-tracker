// Pieces shared by the monthly and yearly recaps.
import type { RankValue } from '../../database/types';
import { isUnrankedQueue } from '../../tracking/GameQueueType';
import { type PeriodAward, type PeriodQueueRecap, type PeriodSummary, type PlayerRecapStats } from '../../tracking/periodData';
import type { CountedEntry, LeagueRecapStats, RecapPeriod, TFTRecapStats } from '../../tracking/recapStats';
import { getAbsoluteLP, isKnownTier } from '../../tracking/util';
import { type GameTranslations } from '../../translation/translation';
import { type Child, text, textWithThumbnail } from '../components/v2';
import {
	formatNumber,
	formatPercent,
	formatPlayTime,
	formatRankProgression,
	formatRank,
	formatSignedLP,
	medalOf,
} from '../formatting';
import { rankEmblemUrl } from '../links';
import { safeRiotId } from '../notifications/shared';
import type { RecapAssets } from './names';

type AnyStats = LeagueRecapStats | TFTRecapStats;

export const isTftRecap = (recap: PeriodQueueRecap): boolean => recap.kind === 'tft';

// "Novembre 2026" / "2026"
export const periodLabel = (t: GameTranslations, period: RecapPeriod): string =>
	period.kind === 'month' ? `${t.monthNames[period.month - 1]} ${period.year}` : `${period.year}`;

// The line under the headline: games, balance, players, time…
export const summaryFacts = (t: GameTranslations, recap: PeriodQueueRecap, summary: PeriodSummary): string[] => {
	const ui = t.ui.recap;
	const gamesLabel = ui.games(summary.uniqueGames, summary.participations);
	const facts: string[] = [];
	if (recap.kind === 'tft') {
		facts.push(gamesLabel);
		if (summary.averagePlacement !== null) facts.push(ui.avgPlacement(formatNumber(t, summary.averagePlacement, 1)));
		if (summary.firstPlaces > 0) facts.push(ui.firsts(summary.firstPlaces));
	} else {
		facts.push(gamesLabel, `${t.recap.winsLosses(summary.wins, summary.losses)} · ${formatPercent(t, summary.winrate)}`);
	}
	facts.push(ui.activePlayers(summary.activePlayers), formatPlayTime(summary.timePlayedSeconds));
	return facts;
};

// "# +64 LP" — or, without LP (inhouse), the balance of the period.
export const summaryHeadline = (t: GameTranslations, recap: PeriodQueueRecap, summary: PeriodSummary): string =>
	summary.totalLp !== null ? formatSignedLP(t, summary.totalLp) : recap.kind === 'tft' ? t.ui.recap.games(summary.uniqueGames, summary.participations) : t.recap.winsLosses(summary.wins, summary.losses);

const awardDetail = (t: GameTranslations, award: PeriodAward): string => {
	switch (award.id) {
		case 'biggestGain':
		case 'worstMonth':
			return formatSignedLP(t, award.value);
		case 'bestWinrate':
			return `${formatPercent(t, award.value)} · ${t.recap.games(award.totalGames)}`;
		case 'bestKda':
		case 'bestPlacement':
			return formatNumber(t, award.value, 2);
		case 'grinder':
			return `${t.recap.games(award.totalGames)} · ${formatPlayTime(award.timePlayedSeconds)}`;
		case 'longestStreak':
			return `${award.value}`;
		case 'mostFirsts':
			return `×${award.value}`;
	}
};

const awardLabel = (t: GameTranslations, award: PeriodAward, period: RecapPeriod): string =>
	period.kind === 'year' ? t.ui.period.yearlyAwards[award.id]
		: award.id === 'worstMonth' ? t.ui.period.yearlyAwards.worstMonth : t.recap.awards[award.id];

// The awards, then the server's favorite champion / trait (with its portrait).
export const awardChildren = (
	t: GameTranslations,
	recap: PeriodQueueRecap,
	awards: PeriodAward[],
	period: RecapPeriod,
	assets: RecapAssets,
): Child[] => {
	const lines = awards.map(award => `${awardLabel(t, award, period)} — **${safeRiotId(award.player)}** (${awardDetail(t, award)})`);
	const children: Child[] = [];
	const awardsText = text(...lines);
	if (awardsText) children.push(awardsText);
	if (recap.favorite && recap.entries.length >= 2) {
		const tft = recap.kind === 'tft';
		const labels = period.kind === 'year' ? t.ui.period.yearlyAwards : { serverChampion: t.recap.awards.serverChampion, serverTrait: t.recap.awards.serverTrait };
		const name = tft ? assets.names.trait(recap.favorite.name) : assets.names.champion(recap.favorite.name);
		children.push(textWithThumbnail(
			`${tft ? labels.serverTrait : labels.serverChampion} — **${name}** (${t.recap.games(recap.favorite.games)})`,
			tft ? null : assets.championIcons.get(recap.favorite.name),
			name,
		));
	}
	return children;
};

const favoritesText = (t: GameTranslations, favorites: CountedEntry[], name: (raw: string) => string, label: string): string | null =>
	favorites.length > 0 ? `${label} : ${favorites.map(entry => `${name(entry.name)} (${entry.games} · ${formatPercent(t, entry.winrate)})`).join(', ')}` : null;

// The rank the emblem stands for: where the period ended (else its peak).
export const emblemRank = (stats: AnyStats): RankValue | undefined => stats.endRank ?? stats.peakRank;

export const emblemUrlOf = (stats: AnyStats): string | null => {
	const rank = emblemRank(stats);
	return rank && isKnownTier(rank.tier) ? rankEmblemUrl(rank.tier) : null;
};

// Everything a player's block says; shared by the monthly and the yearly recap.
export const playerLines = (
	t: GameTranslations,
	recap: PeriodQueueRecap,
	index: number,
	period: RecapPeriod,
	assets: RecapAssets,
	// The yearly recap shows the favorites apart, with the champion's portrait.
	includeFavorites = true,
): string[] => {
	const { player, stats } = recap.entries[index] as PlayerRecapStats<AnyStats>;
	const unranked = isUnrankedQueue(recap.queueType);
	const { peakRank, endRank } = stats;
	const showPeak = peakRank && endRank && getAbsoluteLP(peakRank.tier, peakRank.rank, peakRank.leaguePoints) > getAbsoluteLP(endRank.tier, endRank.rank, endRank.leaguePoints);
	const progression = unranked ? null : formatRankProgression(t, stats.startRank, endRank ?? peakRank);

	const lines: Array<string | null> = [
		`${medalOf(index)} **${safeRiotId(player)}**${unranked ? '' : ` · ${formatSignedLP(t, stats.totalLPGain)}`}`,
		progression ? `-# ${progression}${showPeak ? ` · ${t.ui.recap.peak} ${formatRank(t, peakRank)}` : ''}` : null,
		`${t.recap.winsLosses(stats.wins, stats.losses)} · ${formatPercent(t, stats.winrate)} · ${t.recap.games(stats.totalGames)} · ${formatPlayTime(stats.totalTimePlayed)}`,
	];

	let favorites: string | null;
	if (recap.kind === 'league') {
		const s = stats as LeagueRecapStats;
		lines.push(t.ui.recap.leagueLine(
			`${formatNumber(t, s.averageKDA.kills, 1)} / ${formatNumber(t, s.averageKDA.deaths, 1)} / ${formatNumber(t, s.averageKDA.assists, 1)}`,
			formatNumber(t, s.kdaRatio, 2),
			formatNumber(t, s.averageScore, 1),
			s.averageTeamRankLabel ?? null,
			formatNumber(t, s.averageCSPerMin, 1),
		));
		favorites = favoritesText(t, s.topChampions, assets.names.champion, t.ui.recap.favoriteChampions);
	} else {
		const s = stats as TFTRecapStats;
		lines.push(t.ui.recap.tftLine(formatNumber(t, s.averagePlacement, 1), formatNumber(t, s.averageLevel, 1), s.firstPlaces));
		favorites = favoritesText(t, s.topTraits, assets.names.trait, t.ui.recap.favoriteTraits);
	}

	if (stats.longestWinStreak >= 2) lines.push(t.ui.recap.streak(stats.longestWinStreak));
	if (includeFavorites) lines.push(favorites);
	// A "best month" that lost LP isn't one; same for a worst month that gained.
	if (period.kind === 'year' && !unranked) {
		if (stats.bestMonth && stats.bestMonth.lpGain > 0) lines.push(t.ui.recap.bestMonth(t.monthNames[stats.bestMonth.month - 1], formatSignedLP(t, stats.bestMonth.lpGain)));
		if (stats.worstMonth && stats.worstMonth.lpGain < 0) lines.push(t.ui.recap.worstMonth(t.monthNames[stats.worstMonth.month - 1], formatSignedLP(t, stats.worstMonth.lpGain)));
	}
	return lines.filter((line): line is string => line !== null);
};

// "Champions favoris : Ahri (40 · 62 %), …" with the portrait of the first one.
export const favoritesChild = (t: GameTranslations, recap: PeriodQueueRecap, index: number, assets: RecapAssets): Child | null => {
	if (recap.kind === 'league') {
		const { topChampions } = recap.entries[index].stats;
		const line = favoritesText(t, topChampions, assets.names.champion, t.ui.recap.favoriteChampions);
		if (!line) return null;
		return textWithThumbnail(line, assets.championIcons.get(topChampions[0].name), assets.names.champion(topChampions[0].name));
	}
	const line = favoritesText(t, recap.entries[index].stats.topTraits, assets.names.trait, t.ui.recap.favoriteTraits);
	return line ? text(line) : null;
};
