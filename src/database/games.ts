import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import type { RankSnapshot } from '../tracking/util';
import { MIN_GAME_DURATION_SECONDS } from '../tracking/util';
import { execute, fromBoolean, queryAll, queryOne, toBoolean } from './db';
import type { LeagueGameRow, TFTGameRow } from './types';

export const savedMatchEnd = (kind: 'league' | 'tft', accountId: number, matchId: string): number | undefined =>
	queryOne<{ gameEndTimestamp: number }>(
		`SELECT gameEndTimestamp FROM ${kind === 'league' ? 'league_games' : 'tft_games'} WHERE accountId = ? AND matchId = ?`,
		[accountId, matchId],
	)?.gameEndTimestamp;

// Rank before / after the game, or null for a game caught up after a
// downtime (only the rank after the latest game of the batch is known).
const rankParams = (snapshot: RankSnapshot | null, lpGain: number | null) => ({
	lpGain,
	tierBefore: snapshot?.oldTier ?? null,
	rankBefore: snapshot?.oldRank ?? null,
	lpBefore: snapshot?.oldLP ?? null,
	tierAfter: snapshot?.currentTier ?? null,
	rankAfter: snapshot?.currentRank ?? null,
	lpAfter: snapshot?.currentLP ?? null,
});

// Returns false when the game was already saved.
export const saveLeagueGame = (accountId: number, matchId: string, game: PlayerLeagueGameInfo, snapshot: RankSnapshot | null, lpGain: number | null): boolean =>
	execute(`
		INSERT OR IGNORE INTO league_games (accountId, matchId, queueType, gameEndTimestamp, gameDurationSeconds, win,
			kills, deaths, assists, totalCS, damage, visionScore, pings, scoreRating, teamRankPosition, championName, championId,
			lpGain, tierBefore, rankBefore, lpBefore, tierAfter, rankAfter, lpAfter)
		VALUES (:accountId, :matchId, :queueType, :gameEndTimestamp, :gameDurationSeconds, :win,
			:kills, :deaths, :assists, :totalCS, :damage, :visionScore, :pings, :scoreRating, :teamRankPosition, :championName, :championId,
			:lpGain, :tierBefore, :rankBefore, :lpBefore, :tierAfter, :rankAfter, :lpAfter)
	`, {
		accountId,
		matchId,
		queueType: game.queueType,
		gameEndTimestamp: game.gameEndTimestamp,
		gameDurationSeconds: game.gameDurationSeconds,
		win: fromBoolean(game.win),
		kills: game.kills,
		deaths: game.deaths,
		assists: game.assists,
		totalCS: game.totalCS,
		damage: game.damage,
		visionScore: game.visionScore,
		pings: game.pings,
		scoreRating: game.scoreRating,
		teamRankPosition: game.teamRankPosition,
		championName: game.championName,
		championId: game.championId,
		...rankParams(snapshot, lpGain),
	}) > 0;

export const saveTFTGame = (accountId: number, matchId: string, game: PlayerTFTGameInfo, snapshot: RankSnapshot | null, lpGain: number | null): boolean =>
	execute(`
		INSERT OR IGNORE INTO tft_games (accountId, matchId, queueType, gameEndTimestamp, gameDurationSeconds, win,
			placement, level, roundEliminated, playersEliminated, totalDamageToPlayers, goldLeft, mainTraits,
			lpGain, tierBefore, rankBefore, lpBefore, tierAfter, rankAfter, lpAfter)
		VALUES (:accountId, :matchId, :queueType, :gameEndTimestamp, :gameDurationSeconds, :win,
			:placement, :level, :roundEliminated, :playersEliminated, :totalDamageToPlayers, :goldLeft, :mainTraits,
			:lpGain, :tierBefore, :rankBefore, :lpBefore, :tierAfter, :rankAfter, :lpAfter)
	`, {
		accountId,
		matchId,
		queueType: game.queueType,
		gameEndTimestamp: game.gameEndTimestamp,
		gameDurationSeconds: game.gameDurationSeconds,
		win: fromBoolean(game.win),
		placement: game.placement,
		level: game.level,
		roundEliminated: game.roundEliminated,
		playersEliminated: game.playersEliminated,
		totalDamageToPlayers: game.totalDamageToPlayers,
		goldLeft: game.goldLeft,
		mainTraits: game.mainTraits.join(', '),
		...rankParams(snapshot, lpGain),
	}) > 0;

const groupByAccount = <T extends { accountId: number }>(games: T[]): Map<number, T[]> =>
	Map.groupBy(games, game => game.accountId);

// Games of `accountIds` that ended in [start, end), remakes excluded.
const rangeQuery = (table: string, accountIds: number[]) => `
	SELECT * FROM ${table}
	WHERE accountId IN (${accountIds.map(() => '?').join(', ')})
		AND gameEndTimestamp >= ? AND gameEndTimestamp < ?
		AND gameDurationSeconds >= ?
	ORDER BY gameEndTimestamp
`;

type WithIntegerWin<T> = Omit<T, 'win'> & { win: number };

export const listLeagueGamesInRange = (accountIds: number[], start: Date, end: Date): Map<number, LeagueGameRow[]> => {
	if (accountIds.length === 0) return new Map();
	const rows = queryAll<WithIntegerWin<LeagueGameRow>>(rangeQuery('league_games', accountIds), [...accountIds, start.getTime(), end.getTime(), MIN_GAME_DURATION_SECONDS]);
	return groupByAccount(rows.map(row => ({ ...row, win: toBoolean(row.win) })));
};

export const listTFTGamesInRange = (accountIds: number[], start: Date, end: Date): Map<number, TFTGameRow[]> => {
	if (accountIds.length === 0) return new Map();
	const rows = queryAll<WithIntegerWin<TFTGameRow>>(rangeQuery('tft_games', accountIds), [...accountIds, start.getTime(), end.getTime(), MIN_GAME_DURATION_SECONDS]);
	return groupByAccount(rows.map(row => ({ ...row, win: toBoolean(row.win) })));
};

export interface RecentOutcome {
	matchId: string;
	win: boolean;
}

// The latest games of an account in a queue, newest first (ties on the end
// time are broken by insertion order).
export const listRecentOutcomes = (kind: 'league' | 'tft', accountId: number, queueType: string, limit: number): RecentOutcome[] =>
	queryAll<{ matchId: string; win: number }>(
		`SELECT matchId, win FROM ${kind === 'league' ? 'league_games' : 'tft_games'}
		WHERE accountId = ? AND queueType = ? AND gameDurationSeconds >= ?
		ORDER BY gameEndTimestamp DESC, id DESC LIMIT ?`,
		[accountId, queueType, MIN_GAME_DURATION_SECONDS, limit],
	).map(row => ({ matchId: row.matchId, win: toBoolean(row.win) }));

export interface SavedRank {
	tier: string;
	rank: string;
	lp: number;
}

// Every rank reached after a saved game of the account in the queue, except
// the one of `exceptMatchId`.
export const listRanksReached = (kind: 'league' | 'tft', accountId: number, queueType: string, exceptMatchId: string): SavedRank[] =>
	queryAll<{ tier: string; rank: string; lp: number }>(
		`SELECT tierAfter AS tier, rankAfter AS rank, lpAfter AS lp FROM ${kind === 'league' ? 'league_games' : 'tft_games'}
		WHERE accountId = ? AND queueType = ? AND matchId != ?
			AND tierAfter IS NOT NULL AND rankAfter IS NOT NULL AND lpAfter IS NOT NULL`,
		[accountId, queueType, exceptMatchId],
	);

export const deleteGamesBefore = (before: Date): { league: number; tft: number } => ({
	league: execute('DELETE FROM league_games WHERE gameEndTimestamp < ?', [before.getTime()]),
	tft: execute('DELETE FROM tft_games WHERE gameEndTimestamp < ?', [before.getTime()]),
});
