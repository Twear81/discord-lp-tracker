import type { GameQueueType } from '../tracking/GameQueueType';
import { MIN_GAME_DURATION_SECONDS } from '../tracking/util';
import { execute, queryAll, queryOne, transaction } from './db';
import type { QueueRank, RankValue } from './types';

// queue_ranks rows are created by their first write (UPSERT): reading a queue
// an account never played returns an empty row instead.

const RANK_COLUMNS = `r.accountId, r.queueType, r.currentTier, r.currentRank, r.currentLP, r.oldTier, r.oldRank, r.oldLP,
	r.dayWins, r.dayLosses, r.dayStartTier, r.dayStartRank, r.dayStartLP, r.dayStartAt`;

export const emptyQueueRank = (accountId: number, queueType: GameQueueType): QueueRank => ({
	accountId,
	queueType,
	currentTier: null,
	currentRank: null,
	currentLP: null,
	oldTier: null,
	oldRank: null,
	oldLP: null,
	dayWins: 0,
	dayLosses: 0,
	dayStartTier: null,
	dayStartRank: null,
	dayStartLP: null,
	dayStartAt: null,
});

export const getQueueRank = (accountId: number, queueType: GameQueueType): QueueRank =>
	queryOne<QueueRank>(`SELECT ${RANK_COLUMNS} FROM queue_ranks r WHERE r.accountId = ? AND r.queueType = ?`, [accountId, queueType])
	?? emptyQueueRank(accountId, queueType);

// Rows of the accounts `serverId` follows, for one queue.
export const listQueueRanksOfServer = (serverId: string, queueType: GameQueueType): QueueRank[] =>
	queryAll<QueueRank>(`
		SELECT ${RANK_COLUMNS} FROM queue_ranks r
		JOIN subscriptions s ON s.accountId = r.accountId
		WHERE s.serverId = ? AND r.queueType = ?
	`, [serverId, queueType]);

// A game counted in today's recap.
export const recordDailyResult = (accountId: number, queueType: GameQueueType, win: boolean): void => {
	execute(`
		INSERT INTO queue_ranks (accountId, queueType, dayWins, dayLosses) VALUES (:accountId, :queueType, :wins, :losses)
		ON CONFLICT (accountId, queueType) DO UPDATE SET
			dayWins = dayWins + excluded.dayWins,
			dayLosses = dayLosses + excluded.dayLosses
	`, { accountId, queueType, wins: win ? 1 : 0, losses: win ? 0 : 1 });
};

// Rank after a processed game: the previous current rank becomes old*.
export const applyNewRank = (accountId: number, queueType: GameQueueType, rank: RankValue): void => {
	execute(`
		INSERT INTO queue_ranks (accountId, queueType, currentTier, currentRank, currentLP)
		VALUES (:accountId, :queueType, :tier, :rank, :lp)
		ON CONFLICT (accountId, queueType) DO UPDATE SET
			oldTier = currentTier,
			oldRank = currentRank,
			oldLP = currentLP,
			currentTier = excluded.currentTier,
			currentRank = excluded.currentRank,
			currentLP = excluded.currentLP
	`, { accountId, queueType, tier: rank.tier, rank: rank.rank, lp: rank.leaguePoints });
};

// First known rank of a queue: current and start of day, nothing before it.
export const initializeRank = (accountId: number, queueType: GameQueueType, rank: RankValue, at: number): void => {
	execute(`
		INSERT INTO queue_ranks (accountId, queueType, currentTier, currentRank, currentLP, dayStartTier, dayStartRank, dayStartLP, dayStartAt)
		VALUES (:accountId, :queueType, :tier, :rank, :lp, :tier, :rank, :lp, :at)
		ON CONFLICT (accountId, queueType) DO UPDATE SET
			currentTier = excluded.currentTier,
			currentRank = excluded.currentRank,
			currentLP = excluded.currentLP,
			dayStartTier = excluded.dayStartTier,
			dayStartRank = excluded.dayStartRank,
			dayStartLP = excluded.dayStartLP,
			dayStartAt = excluded.dayStartAt
	`, { accountId, queueType, tier: rank.tier, rank: rank.rank, lp: rank.leaguePoints, at });
};

// Start-of-day rank the daily recap compares against (null = unranked). It
// deliberately leaves current* / old* alone: those only move when a game is
// processed.
export const setDayStartSnapshot = (accountId: number, queueType: GameQueueType, rank: RankValue | null, at: number): void => {
	execute(`
		INSERT INTO queue_ranks (accountId, queueType, dayStartTier, dayStartRank, dayStartLP, dayStartAt)
		VALUES (:accountId, :queueType, :tier, :rank, :lp, :at)
		ON CONFLICT (accountId, queueType) DO UPDATE SET
			dayStartTier = excluded.dayStartTier,
			dayStartRank = excluded.dayStartRank,
			dayStartLP = excluded.dayStartLP,
			dayStartAt = excluded.dayStartAt
	`, { accountId, queueType, tier: rank?.tier ?? null, rank: rank?.rank ?? null, lp: rank?.leaguePoints ?? null, at });
};

export const resetDailyStats = (): number =>
	execute(`
		UPDATE queue_ranks SET dayWins = 0, dayLosses = 0,
			dayStartTier = NULL, dayStartRank = NULL, dayStartLP = NULL, dayStartAt = NULL
	`);

// Restore only today's results, including queues without a rank snapshot
// (Inhouse). A restart on the same day must not erase genuine wins.
export const rebuildDailyResults = (start: Date): void => transaction(() => {
	execute('UPDATE queue_ranks SET dayWins = 0, dayLosses = 0 WHERE dayWins != 0 OR dayLosses != 0');
	for (const table of ['league_games', 'tft_games']) {
		execute(`
			INSERT INTO queue_ranks (accountId, queueType, dayWins, dayLosses)
			SELECT accountId, queueType, SUM(win), COUNT(*) - SUM(win)
			FROM ${table} WHERE gameEndTimestamp >= ? AND gameDurationSeconds >= ?
			GROUP BY accountId, queueType
			ON CONFLICT (accountId, queueType) DO UPDATE SET
				dayWins = excluded.dayWins, dayLosses = excluded.dayLosses
		`, [start.getTime(), MIN_GAME_DURATION_SECONDS]);
	}
});
