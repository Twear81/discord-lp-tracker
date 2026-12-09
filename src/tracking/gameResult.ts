import type { RankValue } from '../database/types';

// What a notification shows about the rank. `rank` is null when Riot has no
// rank for the queue (placements), `previousRank` when there was none before
// the game (first ranked game), `lpChange` when the gain is unknown (placements,
// or the first ranked game after them).
export interface GameResult {
	rank: RankValue | null;
	previousRank: RankValue | null;
	lpChange: number | null;
}
