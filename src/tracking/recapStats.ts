// Pure statistics behind the monthly and yearly recaps. Kept free of Discord
// and database imports so they can be unit-tested.
import { getTeamRankLabelFromPosition } from '../riot/matchStats';
import { getAbsoluteLP, isKnownTier } from './util';

// The fields both game tables share.
export interface RecapGame {
	// Riot match id: two tracked players of one match share it.
	matchId: string;
	gameEndTimestamp: number;
	gameDurationSeconds: number;
	win: boolean;
	lpGain: number | null;
	tierBefore: string | null;
	rankBefore: string | null;
	lpBefore: number | null;
	rankAfter: string | null;
	tierAfter: string | null;
	lpAfter: number | null;
}

export interface RecapLeagueGame extends RecapGame {
	kills: number;
	deaths: number;
	assists: number;
	totalCS: number;
	scoreRating: number;
	teamRankPosition: number | null;
	championName: string;
}

export interface RecapTFTGame extends RecapGame {
	placement: number;
	level: number;
	mainTraits: string | null;
}

export interface PeakRank {
	tier: string;
	rank: string;
	leaguePoints: number;
}

export interface CountedEntry {
	name: string;
	games: number;
	winrate: number;
}

export interface CommonRecapStats {
	totalGames: number;
	totalTimePlayed: number; // in seconds
	totalLPGain: number;
	wins: number;
	losses: number;
	winrate: number;
	longestWinStreak: number;
	// Highest rank reached after a game of the period.
	peakRank?: PeakRank;
	// Rank before the first / after the last game of the period that has one.
	startRank?: PeakRank;
	endRank?: PeakRank;
	// Months (1-12) with the highest / lowest LP gain — meaningful for a yearly recap.
	bestMonth?: { month: number; lpGain: number };
	worstMonth?: { month: number; lpGain: number };
}

export interface LeagueRecapStats extends CommonRecapStats {
	averageKDA: { kills: number; deaths: number; assists: number };
	// (kills + assists) / deaths over the period, deaths floored at 1.
	kdaRatio: number;
	averageScore: number;
	averageCSPerMin: number;
	averageTeamRank?: number;
	averageTeamRankLabel?: string;
	topChampions: CountedEntry[];
}

export interface TFTRecapStats extends CommonRecapStats {
	averagePlacement: number;
	averageLevel: number;
	firstPlaces: number;
	topTraits: CountedEntry[];
}

export const TOP_ENTRIES = 3;

const sum = <T>(items: T[], value: (item: T) => number): number => items.reduce((total, item) => total + value(item), 0);

export const getLongestWinStreak = (games: RecapGame[]): number => {
	let longest = 0;
	let current = 0;
	for (const game of [...games].sort((a, b) => a.gameEndTimestamp - b.gameEndTimestamp)) {
		current = game.win ? current + 1 : 0;
		longest = Math.max(longest, current);
	}
	return longest;
};

export const getPeakRank = (games: RecapGame[]): PeakRank | undefined => {
	let peak: PeakRank | undefined;
	let peakValue = -1;
	for (const { tierAfter, rankAfter, lpAfter } of games) {
		if (!isKnownTier(tierAfter) || rankAfter == null || lpAfter == null) continue;
		const value = getAbsoluteLP(tierAfter, rankAfter, lpAfter);
		if (value > peakValue) {
			peakValue = value;
			peak = { tier: tierAfter, rank: rankAfter, leaguePoints: lpAfter };
		}
	}
	return peak;
};

const toRank = (tier: string | null, rank: string | null, leaguePoints: number | null): PeakRank | undefined =>
	isKnownTier(tier) && rank != null && leaguePoints != null ? { tier, rank, leaguePoints } : undefined;

// Rank before the first game / after the last game that knows it (old and
// catch-up games don't).
export const getStartAndEndRanks = (games: RecapGame[]): { startRank?: PeakRank; endRank?: PeakRank } => {
	const chronological = [...games].sort((a, b) => a.gameEndTimestamp - b.gameEndTimestamp);
	let startRank: PeakRank | undefined;
	for (const game of chronological) {
		startRank = toRank(game.tierBefore, game.rankBefore, game.lpBefore);
		if (startRank) break;
	}
	let endRank: PeakRank | undefined;
	for (const game of chronological.reverse()) {
		endRank = toRank(game.tierAfter, game.rankAfter, game.lpAfter);
		if (endRank) break;
	}
	return { startRank, endRank };
};

// LP gained per month that has at least one game (local time, consistent with the recap date ranges).
const lpByMonth = (games: RecapGame[]): Map<number, number> => {
	const byMonth = new Map<number, number>();
	for (const game of games) {
		const month = new Date(game.gameEndTimestamp).getMonth() + 1;
		byMonth.set(month, (byMonth.get(month) ?? 0) + (game.lpGain ?? 0));
	}
	return byMonth;
};

export const getBestMonth = (games: RecapGame[]): { month: number; lpGain: number } | undefined => {
	let best: { month: number; lpGain: number } | undefined;
	for (const [month, lpGain] of lpByMonth(games)) {
		if (!best || lpGain > best.lpGain) best = { month, lpGain };
	}
	return best;
};

export const getWorstMonth = (games: RecapGame[]): { month: number; lpGain: number } | undefined => {
	let worst: { month: number; lpGain: number } | undefined;
	for (const [month, lpGain] of lpByMonth(games)) {
		if (!worst || lpGain < worst.lpGain) worst = { month, lpGain };
	}
	return worst;
};

// Most frequent names (most games first, then best winrate), at most `limit`.
export const getTopEntries = <T extends RecapGame>(games: T[], namesOf: (game: T) => string[], limit: number = TOP_ENTRIES): CountedEntry[] => {
	const counts = new Map<string, { games: number; wins: number }>();
	for (const game of games) {
		for (const name of namesOf(game)) {
			const entry = counts.get(name) ?? { games: 0, wins: 0 };
			entry.games += 1;
			if (game.win) entry.wins += 1;
			counts.set(name, entry);
		}
	}
	return [...counts.entries()]
		.map(([name, { games: count, wins }]) => ({ name, games: count, winrate: (wins / count) * 100 }))
		.sort((a, b) => b.games - a.games || b.winrate - a.winrate || a.name.localeCompare(b.name))
		.slice(0, limit);
};

const calculateCommonStats = (games: RecapGame[]): CommonRecapStats => {
	const totalGames = games.length;
	const wins = games.filter(game => game.win).length;
	return {
		totalGames,
		totalTimePlayed: sum(games, game => game.gameDurationSeconds),
		totalLPGain: sum(games, game => game.lpGain ?? 0),
		wins,
		losses: totalGames - wins,
		winrate: totalGames > 0 ? (wins / totalGames) * 100 : 0,
		longestWinStreak: getLongestWinStreak(games),
		peakRank: getPeakRank(games),
		...getStartAndEndRanks(games),
		bestMonth: getBestMonth(games),
		worstMonth: getWorstMonth(games),
	};
};

// `lang` only picks the language of the average team rank label.
export const calculateLeagueStats = (games: RecapLeagueGame[], lang: string): LeagueRecapStats => {
	const common = calculateCommonStats(games);
	const { totalGames, totalTimePlayed } = common;
	const minutesPlayed = totalTimePlayed / 60;

	const teamRankPositions = games
		.map(game => game.teamRankPosition)
		.filter((position): position is number => position != null && position >= 0);
	let averageTeamRank: number | undefined;
	let averageTeamRankLabel: string | undefined;
	if (teamRankPositions.length > 0) {
		averageTeamRank = sum(teamRankPositions, position => position) / teamRankPositions.length;
		const roundedPosition = Math.max(0, Math.min(4, Math.round(averageTeamRank)));
		averageTeamRankLabel = getTeamRankLabelFromPosition(roundedPosition, lang);
	}

	const kills = sum(games, game => game.kills);
	const deaths = sum(games, game => game.deaths);
	const assists = sum(games, game => game.assists);
	return {
		...common,
		averageKDA: { kills: kills / totalGames, deaths: deaths / totalGames, assists: assists / totalGames },
		kdaRatio: (kills + assists) / Math.max(deaths, 1),
		averageScore: sum(games, game => game.scoreRating) / totalGames,
		averageCSPerMin: sum(games, game => game.totalCS) / minutesPlayed,
		averageTeamRank,
		averageTeamRankLabel,
		topChampions: getTopEntries(games, game => [game.championName]),
	};
};

export const splitTraits = (mainTraits: string | null): string[] =>
	(mainTraits ?? '').split(',').map(trait => trait.trim()).filter(trait => trait.length > 0);

export const calculateTFTStats = (games: RecapTFTGame[]): TFTRecapStats => {
	const common = calculateCommonStats(games);
	const { totalGames } = common;
	return {
		...common,
		averagePlacement: sum(games, game => game.placement) / totalGames,
		averageLevel: sum(games, game => game.level) / totalGames,
		firstPlaces: games.filter(game => game.placement === 1).length,
		topTraits: getTopEntries(games, game => splitTraits(game.mainTraits)),
	};
};

export type RecapPeriod =
	| { kind: 'month'; month: number; year: number } // month: 1-12
	| { kind: 'year'; year: number };

// Local-time [start, end) range of a recap period.
export const getPeriodRange = (period: RecapPeriod): { start: Date; end: Date } =>
	period.kind === 'month'
		? { start: new Date(period.year, period.month - 1, 1), end: new Date(period.year, period.month, 1) }
		: { start: new Date(period.year, 0, 1), end: new Date(period.year + 1, 0, 1) };

export const describePeriod = (period: RecapPeriod): string =>
	period.kind === 'month' ? `${period.month}/${period.year}` : `${period.year}`;

// The period a scheduled recap covers: the month / year that just ended.
export const getPreviousMonth = (now: Date): { month: number; year: number } =>
	now.getMonth() === 0
		? { month: 12, year: now.getFullYear() - 1 }
		: { month: now.getMonth(), year: now.getFullYear() };
