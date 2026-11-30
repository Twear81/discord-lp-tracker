// Riot timestamps are in ms, but accept seconds too.
const toMilliseconds = (timestamp: number): number => (timestamp < 1e12 ? timestamp * 1000 : timestamp);

export const MIN_GAME_DURATION_SECONDS = 13 * 60;

// The daily recap is sent at RECAP_CUTOFF_HOUR:RECAP_CUTOFF_MINUTE. The same
// instant is the floor for "last 24h" — anything newer is counted toward
// today's recap. Both src/index.ts (cron) and isTimestampInRecapRange must
// agree on this value, so it lives here as the single source of truth.
export const RECAP_CUTOFF_HOUR = 6;
export const RECAP_CUTOFF_MINUTE = 33;

// Games strictly older than the returned date are purged. The cutoff is the
// 1st of the current month, `yearsToKeep` years back: the purge keeps the last
// `yearsToKeep * 12` full months (plus the current one), so a monthly recap
// never loses part of a month.
export const getPurgeCutoffDate = (now: Date, yearsToKeep: number): Date =>
	new Date(now.getFullYear() - yearsToKeep, now.getMonth(), 1);

// League-V4 / TFT-League often lag a few minutes behind match-v5: a game can
// be listed while the rank still shows the pre-game LP. Within this window
// after the end of the game, an unchanged rank means "not updated yet".
export const RANK_UPDATE_GRACE_MS = 20 * 60 * 1000;

/**
 * True when the rank Riot returns for the game's queue is still exactly the
 * one stored before the game, and the game ended less than
 * RANK_UPDATE_GRACE_MS ago: processing now would announce +0 LP and credit
 * the real change to the next game. Past the window the game is processed
 * anyway (the LP can legitimately stay the same, e.g. a loss at 0 LP).
 */
export const isRankUpdatePending = (
	stored: { currentRank: string | null; currentTier: string | null; currentLP: number | null },
	fetched: { rank?: string; tier?: string; leaguePoints?: number } | undefined,
	gameEndTimestamp: number,
	now: number,
): boolean => {
	// Unranked / in placements: there is no previous rank to compare with.
	if (!fetched || stored.currentTier == null) {
		return false;
	}
	if (now - toMilliseconds(gameEndTimestamp) > RANK_UPDATE_GRACE_MS) {
		return false;
	}
	return fetched.tier === stored.currentTier && fetched.rank === stored.currentRank && fetched.leaguePoints === stored.currentLP;
};

// A game is announced within ~RANK_UPDATE_GRACE_MS of its end in normal
// operation. One found much later (TFT re-enabled on a server after weeks,
// account long untracked) is saved for the recaps but not announced as news.
export const NOTIFICATION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export const isTooOldToAnnounce = (gameEndTimestamp: number, now: number): boolean =>
	now - toMilliseconds(gameEndTimestamp) > NOTIFICATION_MAX_AGE_MS;

// How many recent match ids each tracking cycle asks Riot for. A match list
// costs one request whatever its length, and only the ids that are actually
// new trigger a match-detail call: the depth lets a cycle catch up on the
// games played while the bot was down instead of only seeing the last one.
export const MATCH_HISTORY_DEPTH = 10;

/**
 * Match ids (newest first, as Riot returns them) that came after
 * `lastKnownId`, in chronological order. Without a known id only the latest
 * match is new (same as when the player was added); when the known id is no
 * longer in the list, every listed match is.
 */
export const getNewMatchIds = (matchIds: string[], lastKnownId: string | null): string[] => {
	if (matchIds.length === 0) return [];
	if (lastKnownId == null) return [matchIds[0]];
	const knownIndex = matchIds.indexOf(lastKnownId);
	const newIds = knownIndex === -1 ? matchIds : matchIds.slice(0, knownIndex);
	return [...newIds].reverse();
};

export type MatchPlan = 'skip' | 'catch-up' | 'latest';

/**
 * What to do with each new match of a batch, given its queue in
 * chronological order (null for a match that isn't tracked). Riot only
 * returns the current rank, so only the latest game of each queue can get it
 * (and the LP gain, and the notification); the older ones are caught up.
 */
export const planMatches = <Q>(queues: Array<Q | null>): MatchPlan[] => {
	const lastIndexByQueue = new Map<Q, number>();
	queues.forEach((queue, index) => {
		if (queue !== null) lastIndexByQueue.set(queue, index);
	});
	return queues.map((queue, index) => {
		if (queue === null) return 'skip';
		return lastIndexByQueue.get(queue) === index ? 'latest' : 'catch-up';
	});
};

export const isGameDurationValid = (durationSeconds: number): boolean => durationSeconds >= MIN_GAME_DURATION_SECONDS;

// Start of the current daily recap window: the latest reset at or before `now`.
export const getRecapRangeStart = (now: Date): Date => {
	const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate(), RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE, 0, 0);
	// Earlier in the day than the cutoff: the window started the day before.
	if (cutoff.getTime() > now.getTime()) {
		cutoff.setDate(cutoff.getDate() - 1);
	}
	return cutoff;
};

// Start of the window the morning recap covers. It runs right at (or a few
// minutes after) the reset, when getRecapRangeStart(now) would already be
// the new, empty window: look half a day back instead.
export const getEndingRecapRangeStart = (now: Date): Date =>
	getRecapRangeStart(new Date(now.getTime() - 12 * 60 * 60 * 1000));

export function isTimestampInRecapRange(timestamp: number): boolean {
	// Convert timestamp to milliseconds if it's in seconds
	if (timestamp < 1e12) {
		timestamp *= 1000;
	}
	return timestamp >= getRecapRangeStart(new Date()).getTime();
}

export const calculateLPDifference = (beforeRank: string, afterRank: string, beforeTier: string, afterTier: string, beforeLP: number, afterLP: number): number => {
	if (!beforeRank || !beforeTier || beforeLP === null || !afterRank || !afterTier || afterLP === null) {
		return 0; // If any data is null, return 0
	}
	const beforeAbsoluteLP = getAbsoluteLP(beforeTier, beforeRank, beforeLP);
	const afterAbsoluteLP = getAbsoluteLP(afterTier, afterRank, afterLP);

	return afterAbsoluteLP - beforeAbsoluteLP;
};

export interface RankSnapshot {
	currentRank: string | null;
	currentTier: string | null;
	currentLP: number | null;
	oldRank: string | null;
	oldTier: string | null;
	oldLP: number | null;
}

// LP won or lost by the last rank change (old* -> current*), or null when
// either side is unknown (first ranked game, unranked player…).
export const getLPGainFromSnapshot = (snapshot: RankSnapshot): number | null => {
	const { currentRank, currentTier, currentLP, oldRank, oldTier, oldLP } = snapshot;
	if (currentRank == null || oldRank == null) {
		return null;
	}
	return calculateLPDifference(oldRank, currentRank, oldTier!, currentTier!, oldLP!, currentLP!);
};

export const TIER_ORDER: readonly string[] = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"];

export const isKnownTier = (tier: string | null | undefined): tier is string => tier != null && TIER_ORDER.includes(tier.toUpperCase());

export const getAbsoluteLP = (tier: string, rank: string, lp: number): number => {
	const rankOrder: string[] = ["IV", "III", "II", "I"];

	const tierIndex = TIER_ORDER.indexOf(tier.toUpperCase());
	const rankIndex = rankOrder.indexOf(rank.toUpperCase());

	if (tierIndex === -1 || rankIndex === -1) return 0; // Safety check for invalid values

	// MASTER, GRANDMASTER and CHALLENGER share one continuous LP ladder (a
	// GM at 520 LP has 520 LP, not 1520): the tier only reflects a ranking
	// threshold, so it must not add an offset of its own.
	if (tierIndex >= 7) {
		return 2800 + lp;
	}

	return tierIndex * 400 + rankIndex * 100 + lp;
};

export const getDurationString = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${minutes}:${secs}`;
};

export const getDisplayRank = (tier: string, rank: string): string => {
	if (!tier || tier.toUpperCase() === 'UNRANKED') {
        return ''; 
    }
    const isHighRank = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(tier);
    return isHighRank ? '' : ` ${rank}`;
};