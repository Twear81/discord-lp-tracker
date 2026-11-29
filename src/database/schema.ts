// Current schema, created by migration 1 (see migrations.ts). Later changes
// go in new migrations, never here.
//
// - A Riot account (accounts) is stored once, whatever the number of Discord
//   servers following it (subscriptions): it is tracked once per cycle, its
//   games are stored once, and each new game is announced on every
//   subscribed server.
// - queue_ranks holds one row per (account, queue) — created on first write.
// - Timestamps are Unix milliseconds.
// - Not STRICT on purpose: a Riot field with an unexpected type (a float
//   duration…) must not make a game impossible to save, which would block
//   the account on that match forever.
export const SCHEMA_V1 = `
CREATE TABLE servers (
	id TEXT PRIMARY KEY,
	channelId TEXT NOT NULL,
	flexToggle INTEGER NOT NULL,
	tftToggle INTEGER NOT NULL,
	lang TEXT NOT NULL,
	createdAt INTEGER NOT NULL
);

CREATE TABLE accounts (
	id INTEGER PRIMARY KEY,
	-- Account-V1 returns a different puuid per API key: RIOT_API (LoL) and
	-- RIOT_API_TFT (TFT).
	puuid TEXT NOT NULL UNIQUE,
	tftPuuid TEXT NOT NULL UNIQUE,
	region TEXT NOT NULL,
	gameName TEXT NOT NULL,
	tagLine TEXT NOT NULL,
	-- Most recent match already processed, per game.
	lastLeagueMatchId TEXT,
	lastTftMatchId TEXT,
	createdAt INTEGER NOT NULL
);

CREATE TABLE subscriptions (
	serverId TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
	accountId INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	createdAt INTEGER NOT NULL,
	PRIMARY KEY (serverId, accountId)
) WITHOUT ROWID;

CREATE INDEX subscriptions_account ON subscriptions (accountId);

CREATE TABLE queue_ranks (
	accountId INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	queueType TEXT NOT NULL,
	-- Rank after the last processed game, and before it.
	currentTier TEXT,
	currentRank TEXT,
	currentLP INTEGER,
	oldTier TEXT,
	oldRank TEXT,
	oldLP INTEGER,
	-- Daily recap: results since the last reset, and the rank at that time.
	dayWins INTEGER NOT NULL DEFAULT 0,
	dayLosses INTEGER NOT NULL DEFAULT 0,
	dayStartTier TEXT,
	dayStartRank TEXT,
	dayStartLP INTEGER,
	dayStartAt INTEGER,
	PRIMARY KEY (accountId, queueType)
) WITHOUT ROWID;

CREATE TABLE league_games (
	id INTEGER PRIMARY KEY,
	accountId INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	matchId TEXT NOT NULL,
	queueType TEXT NOT NULL,
	gameEndTimestamp INTEGER NOT NULL,
	gameDurationSeconds INTEGER NOT NULL,
	win INTEGER NOT NULL,
	kills INTEGER NOT NULL,
	deaths INTEGER NOT NULL,
	assists INTEGER NOT NULL,
	totalCS INTEGER NOT NULL,
	damage INTEGER NOT NULL,
	visionScore INTEGER NOT NULL,
	pings INTEGER NOT NULL,
	scoreRating REAL NOT NULL,
	-- Position in the team by score, 0 = best; NULL when unknown.
	teamRankPosition INTEGER,
	championName TEXT NOT NULL,
	championId INTEGER NOT NULL,
	-- NULL for a game caught up after a downtime (no rank before/after).
	lpGain INTEGER,
	tierBefore TEXT,
	rankBefore TEXT,
	lpBefore INTEGER,
	tierAfter TEXT,
	rankAfter TEXT,
	lpAfter INTEGER,
	UNIQUE (accountId, matchId)
);

CREATE INDEX league_games_end ON league_games (gameEndTimestamp);
CREATE INDEX league_games_account_end ON league_games (accountId, gameEndTimestamp);

CREATE TABLE tft_games (
	id INTEGER PRIMARY KEY,
	accountId INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	matchId TEXT NOT NULL,
	queueType TEXT NOT NULL,
	gameEndTimestamp INTEGER NOT NULL,
	-- Riot sends a fractional game_length.
	gameDurationSeconds REAL NOT NULL,
	win INTEGER NOT NULL,
	placement INTEGER NOT NULL,
	level INTEGER NOT NULL,
	roundEliminated TEXT NOT NULL,
	playersEliminated INTEGER NOT NULL,
	totalDamageToPlayers INTEGER NOT NULL,
	goldLeft INTEGER NOT NULL,
	-- Comma-separated trait names.
	mainTraits TEXT,
	lpGain INTEGER,
	tierBefore TEXT,
	rankBefore TEXT,
	lpBefore INTEGER,
	tierAfter TEXT,
	rankAfter TEXT,
	lpAfter INTEGER,
	UNIQUE (accountId, matchId)
);

CREATE INDEX tft_games_end ON tft_games (gameEndTimestamp);
CREATE INDEX tft_games_account_end ON tft_games (accountId, gameEndTimestamp);
`;
