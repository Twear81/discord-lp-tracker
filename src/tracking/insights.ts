// What made a game remarkable for its player, computed from the games the bot
// has saved: records are "since tracking began", never career records.
import { type GameKind } from '../database/accounts';
import { listRanksReached, listRecentOutcomes } from '../database/games';
import type { RankValue } from '../database/types';
import { getAbsoluteLP, isKnownTier } from './util';

export interface GameInsights {
	// The rank after this game is the highest ever saved for the player in the queue.
	newRecord: boolean;
	// A winning / losing streak that just reached a milestone, or the end of a losing one.
	streak: { kind: 'win' | 'loss' | 'lossEnded'; count: number } | null;
}

export const NO_INSIGHTS: GameInsights = { newRecord: false, streak: null };

// A streak is worth a line only at these lengths, so it stays an event.
export const STREAK_MILESTONES: readonly number[] = [3, 5, 7, 10, 15, 20];
// A losing streak this long is worth celebrating the end of.
export const MIN_ENDED_STREAK = 3;
// A record needs some history to mean anything.
export const MIN_GAMES_FOR_RECORD = 5;
const OUTCOMES_LOOKED_AT = 30;

/**
 * `outcomes`: wins (true) and losses (false), newest first, the game being
 * announced included.
 */
export const computeStreak = (outcomes: readonly boolean[]): GameInsights['streak'] => {
	if (outcomes.length === 0) return null;
	const current = outcomes[0];
	const count = outcomes.findIndex(outcome => outcome !== current);
	const length = count === -1 ? outcomes.length : count;

	if (STREAK_MILESTONES.includes(length)) return { kind: current ? 'win' : 'loss', count: length };
	if (current && length === 1) {
		const rest = outcomes.slice(1);
		const lossesBefore = rest.findIndex(outcome => outcome);
		const losses = lossesBefore === -1 ? rest.length : lossesBefore;
		if (losses >= MIN_ENDED_STREAK) return { kind: 'lossEnded', count: losses };
	}
	return null;
};

const absolute = (rank: { tier: string; rank: string; lp: number }): number | null =>
	isKnownTier(rank.tier) ? getAbsoluteLP(rank.tier, rank.rank, rank.lp) : null;

/**
 * `previous`: the ranks reached after the earlier saved games. A record needs
 * the new rank strictly above every one of them.
 */
export const isNewRecord = (rank: RankValue | null, previous: ReadonlyArray<{ tier: string; rank: string; lp: number }>): boolean => {
	if (!rank || !isKnownTier(rank.tier)) return false;
	const values = previous.map(absolute).filter((value): value is number => value !== null);
	if (values.length < MIN_GAMES_FOR_RECORD) return false;
	return getAbsoluteLP(rank.tier, rank.rank, rank.leaguePoints) > Math.max(...values);
};

// Reads the games already saved, the announced one included.
export const loadInsights = (kind: GameKind, accountId: number, queueType: string, matchId: string, rank: RankValue | null): GameInsights => ({
	newRecord: isNewRecord(rank, listRanksReached(kind, accountId, queueType, matchId)),
	streak: computeStreak(listRecentOutcomes(kind, accountId, queueType, OUTCOMES_LOOKED_AT).map(outcome => outcome.win)),
});
