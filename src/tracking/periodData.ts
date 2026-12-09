// Data behind the monthly and yearly recaps: per-player stats of a queue, the
// collective summary and the awards. Pure (no Discord, no database).
import type { Account } from '../database/types';
import { GameQueueType, isUnrankedQueue } from './GameQueueType';
import type { CountedEntry, LeagueRecapStats, RecapGame, RecapPeriod, RecapTFTGame, TFTRecapStats } from './recapStats';

export interface PlayerRecapStats<TStats> {
	player: Account;
	stats: TStats;
	// The games the stats are made of (collective numbers count unique matches).
	games: RecapGame[];
}

// Entries are sorted by LP gain, best first (most wins for an unranked queue). `favorite`: the server's most
// played champion / trait of the queue over the period.
export type PeriodQueueRecap =
	| { kind: 'league'; queueType: GameQueueType; entries: PlayerRecapStats<LeagueRecapStats>[]; favorite?: CountedEntry }
	| { kind: 'tft'; queueType: GameQueueType; entries: PlayerRecapStats<TFTRecapStats>[]; favorite?: CountedEntry };

// Below this, a winrate / KDA / average placement doesn't mean much.
export const minGamesForAward = (period: RecapPeriod): number => period.kind === 'month' ? 5 : 20;

export interface PeriodSummary {
	// Distinct matches: two tracked players of the same match count once.
	uniqueGames: number;
	// One per player and match; what wins / losses / the winrate count.
	participations: number;
	wins: number;
	losses: number;
	winrate: number;
	activePlayers: number;
	timePlayedSeconds: number;
	// Null for a queue without LP.
	totalLp: number | null;
	// TFT only.
	averagePlacement: number | null;
	firstPlaces: number;
}

export const summarizePeriod = (recap: PeriodQueueRecap): PeriodSummary => {
	const entries = recap.entries as PlayerRecapStats<LeagueRecapStats | TFTRecapStats>[];
	const games = entries.flatMap(entry => entry.games);
	const wins = entries.reduce((total, entry) => total + entry.stats.wins, 0);
	const losses = entries.reduce((total, entry) => total + entry.stats.losses, 0);
	const tftGames = recap.kind === 'tft' ? games as RecapTFTGame[] : [];
	return {
		uniqueGames: new Set(games.map(game => game.matchId)).size,
		participations: games.length,
		wins,
		losses,
		winrate: wins + losses > 0 ? wins / (wins + losses) * 100 : 0,
		activePlayers: entries.length,
		timePlayedSeconds: entries.reduce((total, entry) => total + entry.stats.totalTimePlayed, 0),
		totalLp: isUnrankedQueue(recap.queueType) ? null : entries.reduce((total, entry) => total + entry.stats.totalLPGain, 0),
		averagePlacement: tftGames.length > 0 ? tftGames.reduce((total, game) => total + game.placement, 0) / tftGames.length : null,
		firstPlaces: tftGames.filter(game => game.placement === 1).length,
	};
};

export type AwardId =
	| 'biggestGain' | 'bestWinrate' | 'bestKda' | 'grinder' | 'longestStreak'
	| 'bestPlacement' | 'mostFirsts' | 'worstMonth';

export interface PeriodAward {
	id: AwardId;
	player: Account;
	// The number the award is about (LP, winrate %, KDA, placement, streak, ×firsts, LP).
	value: number;
	totalGames: number;
	timePlayedSeconds: number;
}

// The entry with the highest `value` among the eligible ones (ties: the
// first, i.e. the best LP gain).
const bestBy = <T>(entries: T[], value: (entry: T) => number, eligible: (entry: T) => boolean = () => true): T | undefined =>
	entries.filter(eligible).reduce<T | undefined>((best, entry) => best === undefined || value(entry) > value(best) ? entry : best, undefined);

// Awards of a queue, in display order; none for a single player. Winrate,
// KDA and placement need `minGamesForAward` games; "worst month" exists only
// over a year and only when it really lost LP.
export const computeAwards = (recap: PeriodQueueRecap, period: RecapPeriod): PeriodAward[] => {
	if (recap.entries.length < 2) return [];
	const minGames = minGamesForAward(period);
	const entries = recap.entries as PlayerRecapStats<LeagueRecapStats | TFTRecapStats>[];
	const awards: PeriodAward[] = [];
	const add = (id: AwardId, entry: PlayerRecapStats<LeagueRecapStats | TFTRecapStats> | undefined, value: number): void => {
		if (entry) awards.push({ id, player: entry.player, value, totalGames: entry.stats.totalGames, timePlayedSeconds: entry.stats.totalTimePlayed });
	};
	const enoughGames = (entry: { stats: { totalGames: number } }) => entry.stats.totalGames >= minGames;

	const gain = bestBy(entries, entry => entry.stats.totalLPGain);
	if (gain && gain.stats.totalLPGain > 0 && !isUnrankedQueue(recap.queueType)) add('biggestGain', gain, gain.stats.totalLPGain);

	if (recap.kind === 'league') {
		const winrate = bestBy(recap.entries, entry => entry.stats.winrate, enoughGames);
		add('bestWinrate', winrate, winrate?.stats.winrate ?? 0);
		const kda = bestBy(recap.entries, entry => entry.stats.kdaRatio, enoughGames);
		add('bestKda', kda, kda?.stats.kdaRatio ?? 0);
	} else {
		const placement = bestBy(recap.entries, entry => -entry.stats.averagePlacement, enoughGames);
		add('bestPlacement', placement, placement?.stats.averagePlacement ?? 0);
		const firsts = bestBy(recap.entries, entry => entry.stats.firstPlaces);
		if (firsts && firsts.stats.firstPlaces > 0) add('mostFirsts', firsts, firsts.stats.firstPlaces);
	}

	const grinder = bestBy(entries, entry => entry.stats.totalTimePlayed);
	add('grinder', grinder, grinder?.stats.totalTimePlayed ?? 0);

	const streak = bestBy(entries, entry => entry.stats.longestWinStreak);
	if (streak && streak.stats.longestWinStreak >= 3) add('longestStreak', streak, streak.stats.longestWinStreak);

	if (period.kind === 'year' && !isUnrankedQueue(recap.queueType)) {
		const worst = bestBy(entries, entry => -(entry.stats.worstMonth?.lpGain ?? 0), entry => (entry.stats.worstMonth?.lpGain ?? 0) < 0);
		add('worstMonth', worst, worst?.stats.worstMonth?.lpGain ?? 0);
	}
	return awards;
};
