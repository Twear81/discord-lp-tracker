import { TextChannel } from 'discord.js';
import { updatePlayerLastGameId, updatePlayerCurrentOrLastDayRank, PlayerInfo, updatePlayerLastDayWinLose, getPlayerForQueueInfoForSpecificServer, ServerInfo, saveTFTGameToDatabase, saveLeagueGameToDatabase } from '../database/databaseHelper';
import { getLeagueGameDetailForCurrentPlayer, getRecentLeagueMatchIds, getRecentTFTMatchIds, getPlayerRankInfo, getTFTGameDetailForCurrentPlayer, getTFTPlayerRankInfo, PlayerTFTGameInfo, PlayerLeagueGameInfo } from '../riot';
import { client } from '../client';
import { GameQueueType, ManagedGameQueueType } from './GameQueueType';
import { sendLeagueGameResultMessage, sendTFTGameResultMessage } from './sendMessage';
import { getLPGainFromSnapshot, getNewMatchIds, planMatches, isGameDurationValid, isRankUpdatePending, isTimestampInRecapRange, RankSnapshot } from './util';
import logger from '../logger/logger';
import { AppError, ErrorTypes } from '../error/error';

// What the shared flow needs from a League or TFT game.
interface TrackedGame {
	queueType: GameQueueType;
	gameDurationSeconds: number;
	gameEndTimestamp: number;
	win: boolean;
	customMessage: string | undefined;
}

// League-V4 and TFT-League entries (TFT fields are optional in twisted).
interface RankEntry {
	queueType: string;
	leaguePoints?: number;
	rank?: string;
	tier?: string;
}

type ResultSender<TGame> = (channel: TextChannel, gameName: string, tagline: string, game: TGame, rank: string, tier: string, lpChange: number, updatedLP: number, region: string, matchId: string, customMessage: string | undefined, lang: string) => Promise<void>;

// Everything that differs between League and TFT; the flow itself lives in
// handleNewGame and processGameType.
interface GameProcessor<TGame extends TrackedGame> {
	gameName: 'League' | 'TFT';
	managedQueueType: ManagedGameQueueType;
	getPUUID(player: PlayerInfo): string;
	getLastGameId(player: PlayerInfo): string | null;
	// Newest first.
	getRecentMatchIds(puuid: string, region: string): Promise<string[]>;
	// Throws AppError(UNTRACKED_QUEUE) for matches outside the tracked queues.
	fetchGame(puuid: string, matchId: string, region: string, lang: string): Promise<TGame>;
	isQueueEnabled(server: ServerInfo, queueType: GameQueueType): boolean;
	fetchRanks(puuid: string, region: string): Promise<RankEntry[]>;
	saveGame(playerId: number, snapshot: RankSnapshot | null, game: TGame, matchId: string, lpGain: number | null): Promise<void>;
	sendResult: ResultSender<TGame>;
}

export const leagueGameProcessor: GameProcessor<PlayerLeagueGameInfo> = {
	gameName: 'League',
	managedQueueType: ManagedGameQueueType.LEAGUE,
	getPUUID: (player) => player.puuid,
	getLastGameId: (player) => player.lastGameID,
	// Single API call for the player's recent matches (any type). Their
	// queueId is then checked against the tracked queues in fetchGame.
	getRecentMatchIds: getRecentLeagueMatchIds,
	fetchGame: getLeagueGameDetailForCurrentPlayer,
	// SoloQ, Clash and Ranked 5v5 are always tracked; Flex follows the server toggle.
	isQueueEnabled: (server, queueType) => queueType !== GameQueueType.RANKED_FLEX_SR || server.flextoggle,
	fetchRanks: getPlayerRankInfo,
	saveGame: saveLeagueGameToDatabase,
	sendResult: sendLeagueGameResultMessage,
};

export const tftGameProcessor: GameProcessor<PlayerTFTGameInfo> = {
	gameName: 'TFT',
	managedQueueType: ManagedGameQueueType.TFT,
	getPUUID: (player) => player.tftpuuid,
	getLastGameId: (player) => player.lastTFTGameID,
	getRecentMatchIds: getRecentTFTMatchIds,
	fetchGame: getTFTGameDetailForCurrentPlayer,
	// The TFT processor only runs on servers with tfttoggle on (trackPlayers).
	isQueueEnabled: () => true,
	fetchRanks: getTFTPlayerRankInfo,
	saveGame: saveTFTGameToDatabase,
	sendResult: sendTFTGameResultMessage,
};

type FetchedMatch<TGame> =
	| { matchId: string; status: 'tracked'; game: TGame }
	| { matchId: string; status: 'skipped'; reason: string };

// Fetches a new match and classifies it: games outside the tracked queues,
// in a queue disabled on this server, or remakes are only marked as seen.
async function fetchMatch<TGame extends TrackedGame>(processor: GameProcessor<TGame>, server: ServerInfo, player: PlayerInfo, matchId: string): Promise<FetchedMatch<TGame>> {
	let game: TGame;
	try {
		game = await processor.fetchGame(processor.getPUUID(player), matchId, player.region, server.lang);
	} catch (error) {
		if (error instanceof AppError && error.type === ErrorTypes.UNTRACKED_QUEUE) {
			return { matchId, status: 'skipped', reason: 'non-tracked queue' };
		}
		throw error;
	}
	if (!processor.isQueueEnabled(server, game.queueType)) {
		return { matchId, status: 'skipped', reason: `${game.queueType} disabled on this server` };
	}
	// Remakes / cancelled games (shorter than MIN_GAME_DURATION_SECONDS)
	if (!isGameDurationValid(game.gameDurationSeconds)) {
		return { matchId, status: 'skipped', reason: `remake/cancelled (${game.gameDurationSeconds}s)` };
	}
	return { matchId, status: 'tracked', game };
}

/**
 * Processes the matches a player played since the last known one, oldest
 * first, moving lastGameID forward after each so a failure resumes where it
 * stopped.
 *
 * Riot only exposes the *current* rank, so a rank change can only be
 * attributed to the latest game of each queue in the batch: that one gets the
 * full treatment (rank update, LP gain, notification). Older games of the
 * same queue — only possible after a downtime — are counted and saved for the
 * recaps without LP; the LP gain of the latest game then covers them all, so
 * the monthly / yearly LP totals stay right.
 */
async function handleNewMatches<TGame extends TrackedGame>(processor: GameProcessor<TGame>, server: ServerInfo, player: PlayerInfo, newMatchIds: string[], firstRun: boolean): Promise<void> {
	const tag = `[${processor.gameName}]`;
	const puuid = processor.getPUUID(player);
	logger.info(`➡️ ${tag} ${newMatchIds.length} new match(es) for player ${player.gameName}#${player.tagLine} on server ${server.serverid}: ${newMatchIds.join(', ')}.`);

	// A failed fetch ends the batch there: the following matches are retried
	// next cycle, after it.
	const matches: FetchedMatch<TGame>[] = [];
	for (const matchId of newMatchIds) {
		try {
			matches.push(await fetchMatch(processor, server, player, matchId));
		} catch (error) {
			logger.error(`❌ ${tag} Failed to fetch match ${matchId} for player ${player.gameName}, retrying next cycle:`, error);
			break;
		}
	}

	const plans = planMatches(matches.map(match => match.status === 'tracked' ? match.game.queueType : null));

	for (const [index, match] of matches.entries()) {
		const markAsProcessed = () => updatePlayerLastGameId(server.serverid, puuid, match.matchId, processor.managedQueueType);

		if (match.status === 'skipped') {
			logger.info(`${tag} Skipping match ${match.matchId} for player ${player.gameName}: ${match.reason}.`);
			await markAsProcessed();
			continue;
		}

		if (plans[index] === 'catch-up') {
			await catchUpGame(processor, server, player, match.matchId, match.game);
			await markAsProcessed();
			continue;
		}

		const done = await handleLatestGame(processor, server, player, match.matchId, match.game, firstRun, markAsProcessed);
		if (!done) {
			// Rank not updated by Riot yet: stop here so this game and the
			// next ones are processed again, in order, next cycle.
			return;
		}
	}
}

// A game followed by a more recent one of the same queue in the batch.
async function catchUpGame<TGame extends TrackedGame>(processor: GameProcessor<TGame>, server: ServerInfo, player: PlayerInfo, matchId: string, game: TGame): Promise<void> {
	const puuid = processor.getPUUID(player);
	logger.info(`[${processor.gameName}] Catching up on match ${matchId} for player ${player.gameName} (no LP: a later game of the same queue follows).`);
	if (isTimestampInRecapRange(game.gameEndTimestamp)) {
		await updatePlayerLastDayWinLose(server.serverid, puuid, game.queueType, game.win);
	}
	await processor.saveGame(player.id, null, game, matchId, null);
}

// Returns false when Riot hasn't applied the LP change yet (nothing written).
async function handleLatestGame<TGame extends TrackedGame>(processor: GameProcessor<TGame>, server: ServerInfo, player: PlayerInfo, matchId: string, game: TGame, firstRun: boolean, markAsProcessed: () => Promise<void>): Promise<boolean> {
	const tag = `[${processor.gameName}]`;
	const puuid = processor.getPUUID(player);

	// 1. Update the daily counters and the rank
	const rankStats = await processor.fetchRanks(puuid, player.region);
	const rankStat = rankStats.find(r => r.queueType === game.queueType);

	// Riot hasn't applied the LP change yet: leave lastGameID untouched (and
	// write nothing) so the next cycle processes this match again. Not on the
	// first run, which only catches up silently.
	if (!firstRun) {
		const storedRank = await getPlayerForQueueInfoForSpecificServer(server.serverid, puuid, game.queueType);
		if (isRankUpdatePending(storedRank, rankStat, game.gameEndTimestamp, Date.now())) {
			logger.info(`${tag} Rank of ${player.gameName} not updated by Riot yet for match ${matchId}, retrying next cycle.`);
			return false;
		}
	}

	if (isTimestampInRecapRange(game.gameEndTimestamp)) {
		await updatePlayerLastDayWinLose(server.serverid, puuid, game.queueType, game.win);
	}

	if (rankStat) {
		await updatePlayerCurrentOrLastDayRank(server.serverid, puuid, true, game.queueType, rankStat.leaguePoints!, rankStat.rank!, rankStat.tier!);
	}

	await markAsProcessed();
	logger.info(`${tag} DB updated for player ${player.gameName} with match ${matchId}.`);

	const playerQueueInfo = await getPlayerForQueueInfoForSpecificServer(server.serverid, puuid, game.queueType);
	const lpGain = getLPGainFromSnapshot(playerQueueInfo);
	if (lpGain === null) {
		logger.warn(`${tag} Can't compute the LP gain of match ${matchId}: missing rank before or after.`);
	}

	// 2. Save the game for the recaps — before the first-run / channel checks
	// below, so a game detected at startup or on a server whose channel was
	// deleted still counts.
	await processor.saveGame(player.id, playerQueueInfo, game, matchId, lpGain ?? 0);

	// 3. Notify
	if (firstRun) {
		logger.info(`${tag} First run: skipping notification for ${player.gameName}.`);
		return true;
	}

	// channels.fetch() throws (Unknown Channel) instead of returning null when
	// the channel was deleted — bail out of this notification only.
	let channel: TextChannel;
	try {
		channel = await client.channels.fetch(server.channelid) as TextChannel;
	} catch (error) {
		logger.error(`❌ ${tag} Failed to find channel with ID ${server.channelid} for server ${server.serverid}.`, error);
		return true;
	}

	await processor.sendResult(
		channel,
		player.gameName,
		player.tagLine,
		game,
		playerQueueInfo.currentRank ?? '',
		playerQueueInfo.currentTier ?? 'Unranked',
		lpGain ?? 0,
		playerQueueInfo.currentLP ?? 0,
		player.region,
		matchId,
		game.customMessage,
		server.lang,
	);
	logger.info(`✅ ${tag} Notification sent to channel ${channel.id} for player ${player.gameName}.`);
	return true;
}

export async function processGameType<TGame extends TrackedGame>(server: ServerInfo, players: PlayerInfo[], processor: GameProcessor<TGame>, firstRun: boolean): Promise<void> {
	logger.info(`ℹ️ Starting ${processor.gameName} tracking for server ${server.serverid}...`);

	const matchRequests = players.map(player => {
		const puuid = processor.getPUUID(player);
		if (!puuid) {
			return Promise.resolve({ player, matchIds: [] as string[] });
		}
		return processor.getRecentMatchIds(puuid, player.region)
			.then(matchIds => ({ player, matchIds }))
			.catch(error => {
				logger.error(`❌ Failed to fetch ${processor.gameName} matches for ${player.gameName}:`, error);
				return { player, matchIds: [] as string[] }; // Return empty result to not block others
			});
	});

	const results = await Promise.all(matchRequests);

	for (const { player, matchIds } of results) {
		const newMatchIds = getNewMatchIds(matchIds, processor.getLastGameId(player));
		if (newMatchIds.length === 0) continue;

		try {
			await handleNewMatches(processor, server, player, newMatchIds, firstRun);
		} catch (error) {
			logger.error(`❌❌ Critical error processing ${processor.gameName} matches ${newMatchIds.join(', ')} for player ${player.gameName}:`, error);
		}
	}
}
