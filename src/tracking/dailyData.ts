// Data behind the daily recap: who played a queue since the last reset and
// the collective numbers. Pure (no Discord, no database), so it is tested alone.
import type { Account, QueueRank, RankValue } from '../database/types';
import { GameQueueType, isTftQueue as isTFTQueue, isUnrankedQueue } from './GameQueueType';
import type { RecapGame, RecapTFTGame } from './recapStats';
import { calculateLPDifference } from './util';

export { isTFTQueue };

export interface DailyPlayerRecap {
	account: Account;
	queue: QueueRank;
	// Null when the start-of-day rank is unknown (placements finished today).
	lpChange: number | null;
	// The player's games of the queue since the last reset.
	games: RecapGame[];
}

export interface DailyQueueRecap {
	queueType: GameQueueType;
	players: DailyPlayerRecap[];
}

export const currentRankOf = (queue: QueueRank): RankValue | null =>
	queue.currentTier !== null && queue.currentRank !== null && queue.currentLP !== null
		? { tier: queue.currentTier, rank: queue.currentRank, leaguePoints: queue.currentLP } : null;

export const dayStartRankOf = (queue: QueueRank): RankValue | null =>
	queue.dayStartTier !== null && queue.dayStartRank !== null && queue.dayStartLP !== null
		? { tier: queue.dayStartTier, rank: queue.dayStartRank, leaguePoints: queue.dayStartLP } : null;

// Accounts that played the queue since the last reset and have a current
// rank (unless the queue has none), best LP change first; unknown changes
// (placements) come last. Without LP (inhouses): best win balance first.
export const generateDailyPlayerRecaps = <TGame extends RecapGame & { queueType: string }>(
	accounts: Account[],
	queueRanks: QueueRank[],
	gamesByAccount: Map<number, TGame[]>,
): DailyPlayerRecap[] => {
	const accountsById = new Map(accounts.map(account => [account.id, account]));
	return queueRanks.flatMap<DailyPlayerRecap>(queue => {
		const account = accountsById.get(queue.accountId);
		const current = currentRankOf(queue);
		const unranked = isUnrankedQueue(queue.queueType);
		if (!account || queue.dayWins + queue.dayLosses === 0 || (!current && !unranked)) return [];
		const start = dayStartRankOf(queue);
		return [{
			account,
			queue,
			lpChange: start && current ? calculateLPDifference(start.rank, current.rank, start.tier, current.tier, start.leaguePoints, current.leaguePoints) : null,
			games: (gamesByAccount.get(account.id) ?? []).filter(game => game.queueType === queue.queueType),
		}];
	}).sort((a, b) =>
		(b.lpChange ?? -Infinity) - (a.lpChange ?? -Infinity)
		|| (b.queue.dayWins - b.queue.dayLosses) - (a.queue.dayWins - a.queue.dayLosses)
		|| b.queue.dayWins - a.queue.dayWins);
};

export interface DailySummary {
	// Distinct matches: two tracked players of the same match count once.
	uniqueGames: number;
	// One per player and match; what the win/loss counters count.
	participations: number;
	wins: number;
	losses: number;
	activePlayers: number;
	timePlayedSeconds: number;
	// Sum of the known LP changes; null for a queue without LP or when no change is known.
	totalLp: number | null;
	// Players whose change is unknown (placements): not part of `totalLp`.
	unknownLpPlayers: number;
	// TFT only, from the saved games.
	averagePlacement: number | null;
	firstPlaces: number;
}

// Collective numbers of a queue. Win / loss counters count participations;
// the game rows (when saved) tell how many of those are the same match.
export const summarizeDaily = (queueType: GameQueueType, players: DailyPlayerRecap[]): DailySummary => {
	const participations = players.reduce((total, player) => total + player.queue.dayWins + player.queue.dayLosses, 0);
	const rows = players.flatMap(player => player.games);
	const duplicates = rows.length - new Set(rows.map(game => game.matchId)).size;
	const known = players.filter(player => player.lpChange !== null);
	const unranked = isUnrankedQueue(queueType);
	const tftGames = isTFTQueue(queueType) ? rows as RecapTFTGame[] : [];
	return {
		uniqueGames: participations - duplicates,
		participations,
		wins: players.reduce((total, player) => total + player.queue.dayWins, 0),
		losses: players.reduce((total, player) => total + player.queue.dayLosses, 0),
		activePlayers: players.length,
		timePlayedSeconds: rows.reduce((total, game) => total + game.gameDurationSeconds, 0),
		totalLp: unranked || known.length === 0 ? null : known.reduce((total, player) => total + player.lpChange!, 0),
		unknownLpPlayers: unranked ? 0 : players.length - known.length,
		averagePlacement: tftGames.length > 0 ? tftGames.reduce((total, game) => total + game.placement, 0) / tftGames.length : null,
		firstPlaces: tftGames.filter(game => game.placement === 1).length,
	};
};
