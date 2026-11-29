import type { DatabaseSync } from 'node:sqlite';

// One-shot import of the Sequelize-era database (tables Servers, Players,
// SoloQs… LeagueGames, TFTGames) into the current schema, run by migration 1.
//
// The old schema stored one Player row per (Discord server, Riot account),
// each with its own queue rows and its own copy of every game. They are
// merged here into one account: the most advanced lastGameID wins, the most
// recently updated queue row wins, and duplicate games collapse on
// (accountId, matchId).

export const LEGACY_TABLES = ['Servers', 'Players', 'SoloQs', 'FlexQs', 'ClashQs', 'Ranked5v5s', 'SoloTFTs', 'DoubleTFTs', 'LeagueGames', 'TFTGames'] as const;

const LEGACY_QUEUE_TABLES: Record<string, string> = {
	SoloQs: 'RANKED_SOLO_5x5',
	FlexQs: 'RANKED_FLEX_SR',
	ClashQs: 'RANKED_CLASH',
	Ranked5v5s: 'RANKED_5v5',
	SoloTFTs: 'RANKED_TFT',
	DoubleTFTs: 'RANKED_TFT_DOUBLE_UP',
};

// LeagueGames.teamRank held a label translated in the server language of the
// time; the position is what the code needs.
const TEAM_RANK_POSITIONS: Record<string, number> = {
	'🥇 MVP': 0,
	'🥈 Solide': 1,
	'🥈 Solid': 1,
	'🫥 Invisible': 2,
	'🐢 Traîné': 3,
	'🐢 Dragged': 3,
	'🤡 Ancre': 4,
	'🤡 Anchor': 4,
};

export const teamRankPositionFromLegacyLabel = (label: string | null): number | null =>
	label != null && label in TEAM_RANK_POSITIONS ? TEAM_RANK_POSITIONS[label] : null;

// Sequelize stored dates as '2026-09-15 06:33:01.342 +00:00'.
export const parseLegacyDate = (value: string | null): number | null => {
	if (value == null) return null;
	const time = Date.parse(value);
	return Number.isNaN(time) ? null : time;
};

// Match ids are '<PLATFORM>_<increasing number>'.
const matchNumber = (matchId: string | null): number => {
	if (matchId == null) return -1;
	const number = Number(matchId.split('_')[1]);
	return Number.isFinite(number) ? number : -1;
};

const latestMatchId = (ids: Array<string | null>): string | null =>
	ids.reduce<string | null>((best, id) => (matchNumber(id) > matchNumber(best) ? id : best), null);

const tableExists = (db: DatabaseSync, name: string): boolean =>
	db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !== undefined;

export const hasLegacyTables = (db: DatabaseSync): boolean => tableExists(db, 'Players') || tableExists(db, 'legacy_Players');

// SQLite table names are case-insensitive: "Servers" would clash with the new
// "servers". Moves the old tables out of the way before the new schema is
// created.
export const renameLegacyTables = (db: DatabaseSync): void => {
	for (const table of LEGACY_TABLES) {
		if (tableExists(db, table)) {
			db.exec(`ALTER TABLE "${table}" RENAME TO "legacy_${table}"`);
		}
	}
};

interface LegacyPlayer {
	id: number;
	puuid: string;
	tftpuuid: string;
	serverid: string;
	gameName: string;
	tagLine: string;
	region: string;
	lastGameID: string | null;
	lastTFTGameID: string | null;
	createdAt: string;
	updatedAt: string;
}

interface LegacyQueueRow {
	playerId: number;
	currentRank: string | null;
	currentTier: string | null;
	currentLP: number | null;
	oldRank: string | null;
	oldTier: string | null;
	oldLP: number | null;
	lastDayWin: number | null;
	lastDayLose: number | null;
	lastDayRank: string | null;
	lastDayTier: string | null;
	lastDayLP: number | null;
	lastDayDate: string | null;
	updatedAt: string;
}

export interface LegacyImportResult {
	servers: number;
	accounts: number;
	subscriptions: number;
	leagueGames: number;
	tftGames: number;
}

const all = <T>(db: DatabaseSync, sql: string): T[] => db.prepare(sql).all() as T[];

// Expects the legacy tables renamed (renameLegacyTables) and the new schema
// created; runs inside the migration's transaction.
export const importLegacyData = (db: DatabaseSync): LegacyImportResult => {
	const result: LegacyImportResult = { servers: 0, accounts: 0, subscriptions: 0, leagueGames: 0, tftGames: 0 };

	if (tableExists(db, 'legacy_Servers')) {
		result.servers = Number(db.prepare(`
			INSERT INTO servers (id, channelId, flexToggle, tftToggle, lang, createdAt)
			SELECT serverid, channelid, flextoggle, tfttoggle, lang, CAST(unixepoch(substr(createdAt, 1, 19)) AS INTEGER) * 1000
			FROM legacy_Servers
		`).run().changes);
	}

	if (!tableExists(db, 'legacy_Players')) {
		return result;
	}

	const players = all<LegacyPlayer>(db, 'SELECT * FROM legacy_Players ORDER BY id');
	const knownServers = new Set(all<{ id: string }>(db, 'SELECT id FROM servers').map(row => row.id));

	// Old Player.id -> new accounts.id
	const accountIdByPlayerId = new Map<number, number>();
	const playersByPuuid = Map.groupBy(players, player => player.puuid);

	const insertAccount = db.prepare(`
		INSERT INTO accounts (puuid, tftPuuid, region, gameName, tagLine, lastLeagueMatchId, lastTftMatchId, createdAt)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (tftPuuid) DO UPDATE SET tftPuuid = tftPuuid
		RETURNING id
	`);
	const insertSubscription = db.prepare('INSERT OR IGNORE INTO subscriptions (serverId, accountId, createdAt) VALUES (?, ?, ?)');

	for (const group of playersByPuuid.values()) {
		const newest = group.reduce((a, b) => ((parseLegacyDate(b.updatedAt) ?? 0) > (parseLegacyDate(a.updatedAt) ?? 0) ? b : a));
		const createdAt = Math.min(...group.map(player => parseLegacyDate(player.createdAt) ?? Date.now()));
		const { id: accountId } = insertAccount.get(
			newest.puuid,
			newest.tftpuuid,
			newest.region,
			newest.gameName,
			newest.tagLine,
			latestMatchId(group.map(player => player.lastGameID)),
			latestMatchId(group.map(player => player.lastTFTGameID)),
			createdAt,
		) as { id: number };
		result.accounts++;

		for (const player of group) {
			accountIdByPlayerId.set(player.id, accountId);
			if (knownServers.has(player.serverid)) {
				result.subscriptions += Number(insertSubscription.run(player.serverid, accountId, parseLegacyDate(player.createdAt) ?? createdAt).changes);
			}
		}
	}

	const upsertQueueRank = db.prepare(`
		INSERT INTO queue_ranks (accountId, queueType, currentTier, currentRank, currentLP, oldTier, oldRank, oldLP,
			dayWins, dayLosses, dayStartTier, dayStartRank, dayStartLP, dayStartAt)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (accountId, queueType) DO NOTHING
	`);
	for (const [table, queueType] of Object.entries(LEGACY_QUEUE_TABLES)) {
		if (!tableExists(db, `legacy_${table}`)) continue;
		// Most recently updated first: it wins the ON CONFLICT DO NOTHING.
		const rows = all<LegacyQueueRow>(db, `SELECT * FROM "legacy_${table}"`)
			.sort((a, b) => (parseLegacyDate(b.updatedAt) ?? 0) - (parseLegacyDate(a.updatedAt) ?? 0));
		for (const row of rows) {
			const accountId = accountIdByPlayerId.get(row.playerId);
			if (accountId === undefined) continue;
			upsertQueueRank.run(
				accountId, queueType,
				row.currentTier, row.currentRank, row.currentLP,
				row.oldTier, row.oldRank, row.oldLP,
				row.lastDayWin ?? 0, row.lastDayLose ?? 0,
				row.lastDayTier, row.lastDayRank, row.lastDayLP, parseLegacyDate(row.lastDayDate),
			);
		}
	}

	if (tableExists(db, 'legacy_LeagueGames')) {
		const insertLeagueGame = db.prepare(`
			INSERT OR IGNORE INTO league_games (accountId, matchId, queueType, gameEndTimestamp, gameDurationSeconds, win,
				kills, deaths, assists, totalCS, damage, visionScore, pings, scoreRating, teamRankPosition, championName, championId,
				lpGain, tierBefore, rankBefore, lpBefore, tierAfter, rankAfter, lpAfter)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`);
		for (const game of all<Record<string, string | number | null>>(db, 'SELECT * FROM legacy_LeagueGames ORDER BY id')) {
			const accountId = accountIdByPlayerId.get(game.playerId as number);
			if (accountId === undefined) continue;
			result.leagueGames += Number(insertLeagueGame.run(
				accountId, game.matchId, game.queueType, game.gameEndTimestamp, game.gameDurationSeconds, game.win,
				game.kills, game.deaths, game.assists, game.totalCS, game.damage, game.visionScore, game.pings, game.scoreRating,
				teamRankPositionFromLegacyLabel(game.teamRank as string | null), game.championName, game.championId,
				game.lpGain, game.tierBefore, game.rankBefore, game.lpBefore, game.tierAfter, game.rankAfter, game.lpAfter,
			).changes);
		}
	}

	if (tableExists(db, 'legacy_TFTGames')) {
		const insertTftGame = db.prepare(`
			INSERT OR IGNORE INTO tft_games (accountId, matchId, queueType, gameEndTimestamp, gameDurationSeconds, win,
				placement, level, roundEliminated, playersEliminated, totalDamageToPlayers, goldLeft, mainTraits,
				lpGain, tierBefore, rankBefore, lpBefore, tierAfter, rankAfter, lpAfter)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`);
		for (const game of all<Record<string, string | number | null>>(db, 'SELECT * FROM legacy_TFTGames ORDER BY id')) {
			const accountId = accountIdByPlayerId.get(game.playerId as number);
			if (accountId === undefined) continue;
			result.tftGames += Number(insertTftGame.run(
				accountId, game.matchId, game.queueType, game.gameEndTimestamp, game.gameDurationSeconds, game.win,
				game.placement, game.level, String(game.roundEliminated ?? ''), game.playersEliminated, game.totalDamageToPlayers, game.goldLeft, game.mainTraits,
				game.lpGain, game.tierBefore, game.rankBefore, game.lpBefore, game.tierAfter, game.rankAfter, game.lpAfter,
			).changes);
		}
	}

	return result;
};

export const dropLegacyTables = (db: DatabaseSync): void => {
	// Children first so no foreign key ever points to a missing table.
	for (const table of [...LEGACY_TABLES].reverse()) {
		db.exec(`DROP TABLE IF EXISTS "legacy_${table}"`);
	}
};
