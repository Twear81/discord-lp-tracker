// Data behind /leaderboard and the player profile. Pure (no Discord, no
// database): the command fetches, this module computes.
import type { Account, QueueRank, RankValue } from '../database/types';
import { GameQueueType, isTftQueue } from './GameQueueType';
import { sortPlayersByRank } from './rank';
import {
	calculateLeagueStats,
	calculateTFTStats,
	type CountedEntry,
	type LeagueRecapStats,
	type PeakRank,
	type RecapGame,
	type RecapLeagueGame,
	type RecapTFTGame,
	type TFTRecapStats,
} from './recapStats';
import { getAbsoluteLP, isKnownTier } from './util';

// "Progression" and the profile cover a rolling window.
export const WINDOW_DAYS = 30;
export const LEADERBOARD_PAGE_SIZE = 10;

export const windowStart = (now: Date): Date => new Date(now.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000);

export interface LeaderboardEntry {
	account: Account;
	rank: RankValue;
	// LP gained over the window, from the saved games; null when none is known.
	lpChange: number | null;
	wins: number;
	losses: number;
}

const rankOf = (queue: QueueRank): RankValue => ({ tier: queue.currentTier!, rank: queue.currentRank!, leaguePoints: queue.currentLP! });

// Ranked players of a queue, best first, with their progression over the
// window. `games`: the window's games by account (any queue).
export const buildLeaderboard = <TGame extends RecapGame & { queueType: string }>(
	accounts: Account[],
	queueRanks: QueueRank[],
	games: Map<number, TGame[]>,
	queueType: GameQueueType,
): LeaderboardEntry[] => {
	const accountsById = new Map(accounts.map(account => [account.id, account]));
	return sortPlayersByRank(queueRanks).flatMap(queue => {
		const account = accountsById.get(queue.accountId);
		if (!account) return [];
		const own = (games.get(account.id) ?? []).filter(game => game.queueType === queueType);
		const known = own.filter(game => game.lpGain !== null);
		return [{
			account,
			rank: rankOf(queue),
			lpChange: known.length > 0 ? known.reduce((total, game) => total + game.lpGain!, 0) : null,
			wins: own.filter(game => game.win).length,
			losses: own.filter(game => !game.win).length,
		}];
	});
};

export const pageCount = (total: number, pageSize = LEADERBOARD_PAGE_SIZE): number => Math.max(1, Math.ceil(total / pageSize));

export const clampPage = (page: number, total: number, pageSize = LEADERBOARD_PAGE_SIZE): number =>
	Math.min(Math.max(0, Number.isFinite(page) ? Math.trunc(page) : 0), pageCount(total, pageSize) - 1);

// ---------- LP chart ----------

export interface ChartPoint {
	at: number;
	// Absolute LP (tiers and divisions folded into one number).
	value: number;
}

const absoluteOf = (tier: string | null, rank: string | null, lp: number | null): number | null =>
	isKnownTier(tier) && rank !== null && lp !== null ? getAbsoluteLP(tier, rank, lp) : null;

/**
 * The LP curve as separate segments. A game draws from its rank before to its
 * rank after; the line is cut wherever the rank before a game is not the rank
 * after the previous one (a reset, decay, games the bot did not see) rather
 * than inventing a link.
 */
export const lpChartSegments = (games: RecapGame[]): ChartPoint[][] => {
	const segments: ChartPoint[][] = [];
	let current: ChartPoint[] | null = null;
	let lastAfter: number | null = null;
	for (const game of [...games].sort((a, b) => a.gameEndTimestamp - b.gameEndTimestamp)) {
		const after = absoluteOf(game.tierAfter, game.rankAfter, game.lpAfter);
		if (after === null) {
			current = null;
			lastAfter = null;
			continue;
		}
		const before = absoluteOf(game.tierBefore, game.rankBefore, game.lpBefore);
		if (!current || lastAfter === null || before !== lastAfter) {
			current = before !== null ? [{ at: game.gameEndTimestamp - game.gameDurationSeconds * 1000, value: before }] : [];
			segments.push(current);
		}
		current.push({ at: game.gameEndTimestamp, value: after });
		lastAfter = after;
	}
	return segments;
};

// ---------- Profile ----------

export interface ProfileData {
	account: Account;
	queueType: GameQueueType;
	rank: RankValue | null;
	lpChange: number | null;
	totalGames: number;
	wins: number;
	losses: number;
	winrate: number;
	timePlayedSeconds: number;
	// Best rank reached after a game of the window.
	bestRank?: PeakRank;
	favorite?: CountedEntry;
	league?: Pick<LeagueRecapStats, 'averageKDA' | 'kdaRatio' | 'averageScore'>;
	tft?: Pick<TFTRecapStats, 'averagePlacement' | 'firstPlaces' | 'averageLevel'>;
	segments: ChartPoint[][];
}

export const buildProfile = (
	account: Account,
	queueType: GameQueueType,
	queueRank: QueueRank,
	windowGames: RecapGame[],
	lang: string,
): ProfileData => {
	const rank = queueRank.currentTier !== null && queueRank.currentRank !== null && queueRank.currentLP !== null ? rankOf(queueRank) : null;
	const base = { account, queueType, rank, segments: lpChartSegments(windowGames) };
	if (windowGames.length === 0) {
		return { ...base, lpChange: null, totalGames: 0, wins: 0, losses: 0, winrate: 0, timePlayedSeconds: 0 };
	}
	const stats = isTftQueue(queueType) ? calculateTFTStats(windowGames as RecapTFTGame[]) : calculateLeagueStats(windowGames as RecapLeagueGame[], lang);
	const known = windowGames.some(game => game.lpGain !== null);
	const common = {
		...base,
		lpChange: known ? stats.totalLPGain : null,
		totalGames: stats.totalGames,
		wins: stats.wins,
		losses: stats.losses,
		winrate: stats.winrate,
		timePlayedSeconds: stats.totalTimePlayed,
		bestRank: stats.peakRank,
	};
	if (isTftQueue(queueType)) {
		const tft = stats as TFTRecapStats;
		return { ...common, favorite: tft.topTraits[0], tft: { averagePlacement: tft.averagePlacement, firstPlaces: tft.firstPlaces, averageLevel: tft.averageLevel } };
	}
	const league = stats as LeagueRecapStats;
	return { ...common, favorite: league.topChampions[0], league: { averageKDA: league.averageKDA, kdaRatio: league.kdaRatio, averageScore: league.averageScore } };
};
