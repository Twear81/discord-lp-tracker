import { TextChannel } from 'discord.js';
import { getAllServer, listAllPlayerForSpecificServer, resetLastDayOfAllPlayer, getPlayerForQueueInfoForSpecificServer, listAllPlayerForQueueInfoForSpecificServer, updatePlayerGameNameAndTagLine, setLastDaySnapshotForQueueType, initializeRankForQueueType, RankValue } from '../database/databaseHelper';
import { AppError, ErrorTypes } from '../error/error';
import { getPlayerRankInfo, getTFTPlayerRankInfo, getAccountByPUUID } from '../riot';
import { client } from '../client';
import { GameQueueType } from './GameQueueType';
import { leagueGameProcessor, processGameType, tftGameProcessor } from './gameProcessors';
import { generatePlayerRecapInfo, sendRecapMessage } from './sendMessage';
import { isTimestampInRecapRange } from './util';
import logger from '../logger/logger';

export const trackPlayers = async (firstRun: boolean): Promise<void> => {
	logger.info('------------------------------------');
	logger.info(`🚀 Starting player tracking cycle. First run: ${firstRun}`);

	try {
		const servers = await getAllServer();
		logger.info(`Found ${servers.length} servers to process.`);

		for (const server of servers) {
			const players = await listAllPlayerForSpecificServer(server.serverid);
			if (players.length === 0) {
				logger.info(`No players to track on server ${server.serverid}.`);
				continue;
			}

			// Add classic game processor by default because is always active
			const gameProcessors: Promise<void>[] = [processGameType(server, players, leagueGameProcessor, firstRun)];

			if (server.tfttoggle) {
				gameProcessors.push(processGameType(server, players, tftGameProcessor, firstRun));
			}

			// Process League and TFT in parallel for the current server
			await Promise.all(gameProcessors);
		}
	} catch (error) {
		logger.error('❌ A fatal error occurred during the trackPlayer cycle:', error);
		throw new AppError(ErrorTypes.DATABASE_ERROR, 'Failed to track players');
	}

	logger.info('✅ Player tracking cycle finished.');
	logger.info('------------------------------------');
};

const LEAGUE_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_SOLO_5x5, GameQueueType.RANKED_FLEX_SR, GameQueueType.RANKED_CLASH, GameQueueType.RANKED_5v5];
const TFT_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_TFT, GameQueueType.RANKED_TFT_DOUBLE_UP];

const toRankValue = (entry: { queueType: string; rank?: string; tier?: string; leaguePoints?: number }): [GameQueueType, RankValue] | null => {
	if (!(entry.queueType in GameQueueType) || entry.rank === undefined || entry.tier === undefined || entry.leaguePoints === undefined) {
		return null;
	}
	return [GameQueueType[entry.queueType as keyof typeof GameQueueType], { rank: entry.rank, tier: entry.tier, leaguePoints: entry.leaguePoints }];
};

/**
 * Takes the start-of-day rank snapshot of every queue row the daily recap
 * will compare against.
 *
 * - Daily reset (`haveToResetLastDay`, right after the recap): the snapshot
 *   is the rank the bot already knows. A game still waiting for Riot's rank
 *   update is then processed afterwards and its LP lands in the new day.
 * - Startup: rows without a snapshot for the current day (bot down at the
 *   reset, new player…) take the rank Riot returns now — the games played
 *   during the downtime are caught up by the first tracking run.
 *
 * current* / old* are never touched here, except to initialize a row that has
 * no rank at all yet.
 */
export const initLastDayInfo = async (haveToResetLastDay: boolean): Promise<void> => {
	logger.info('🔄 Starting initLastDayInfo cycle...');
	try {
		if (haveToResetLastDay) {
			await resetLastDayOfAllPlayer();
			logger.info('✅ All players last day info has been reset.');
		}

		const servers = await getAllServer();

		for (const server of servers) {
			const players = await listAllPlayerForSpecificServer(server.serverid);
			if (players.length === 0) continue;

			// A failure on one player must not abort the rest.
			const playerResults = await Promise.allSettled(players.map(async (player) => {
				// Independent Riot calls; each may fail on its own without
				// preventing the snapshot of what the bot already knows.
				const [account, leagueRanks, tftRanks] = await Promise.allSettled([
					getAccountByPUUID(player.puuid, player.region),
					getPlayerRankInfo(player.puuid, player.region),
					getTFTPlayerRankInfo(player.tftpuuid, player.region),
				]);

				if (account.status === 'fulfilled') {
					const { gameName, tagLine } = account.value;
					if (gameName && tagLine && (gameName !== player.gameName || tagLine !== player.tagLine)) {
						logger.info(`✏️ Updating name for ${player.gameName}#${player.tagLine} -> ${gameName}#${tagLine}...`);
						await updatePlayerGameNameAndTagLine(server.serverid, player.puuid, gameName, tagLine);
					}
				}

				const queuesToUpdate: Array<{ queues: readonly GameQueueType[]; puuid: string; ranks: PromiseSettledResult<Array<Parameters<typeof toRankValue>[0]>> }> = [
					{ queues: LEAGUE_QUEUES, puuid: player.puuid, ranks: leagueRanks },
					{ queues: TFT_QUEUES, puuid: player.tftpuuid, ranks: tftRanks },
				];

				for (const { queues, puuid, ranks } of queuesToUpdate) {
					if (ranks.status === 'rejected') {
						logger.warn(`⚠️ Could not fetch ranks for ${player.gameName}#${player.tagLine}, using the stored ones.`, ranks.reason);
					}
					const fetched = new Map(ranks.status === 'fulfilled'
						? ranks.value.map(toRankValue).filter((entry): entry is [GameQueueType, RankValue] => entry !== null)
						: []);

					for (const queueType of queues) {
						const row = await getPlayerForQueueInfoForSpecificServer(server.serverid, puuid, queueType);
						const fetchedRank = fetched.get(queueType);

						if (row.currentTier == null && fetchedRank) {
							await initializeRankForQueueType(server.serverid, puuid, queueType, fetchedRank);
							continue;
						}

						const hasTodaySnapshot = row.lastDayDate != null && isTimestampInRecapRange(row.lastDayDate.valueOf());
						if (hasTodaySnapshot) continue;

						if (haveToResetLastDay || ranks.status === 'rejected') {
							const stored = row.currentTier != null && row.currentRank != null && row.currentLP != null
								? { rank: row.currentRank, tier: row.currentTier, leaguePoints: row.currentLP }
								: null;
							await setLastDaySnapshotForQueueType(server.serverid, puuid, queueType, stored);
						} else {
							await setLastDaySnapshotForQueueType(server.serverid, puuid, queueType, fetchedRank ?? null);
						}
					}
				}
			}));

			for (const [index, result] of playerResults.entries()) {
				if (result.status === 'rejected') {
					logger.error(`❌  A fatal error occurred during initLastDayInfo for player: ${players[index].puuid} :`, result.reason);
				}
			}
		}

		logger.info('✅ initLastDayInfo cycle finished successfully.');
	} catch (error) {
		logger.error('❌ A fatal error occurred during initLastDayInfo:', error);
		throw new AppError(ErrorTypes.DATABASE_ERROR, 'Failed to initialize last day info');
	}
};

export const generateRecapOfTheDay = async (): Promise<void> => {
	logger.info('📝 Starting daily recap generation...');
	try {
		const servers = await getAllServer();
		for (const server of servers) {
			const currentServerID = server.serverid;

			// channels.fetch() throws (Unknown Channel) instead of returning null
			// when the channel was deleted — catch and skip this server only.
			let channel: TextChannel;
			try {
				channel = await client.channels.fetch(server.channelid) as TextChannel;
			} catch (error) {
				logger.error(`❌ Failed to find channel with ID ${server.channelid} for server ${currentServerID}. Skipping recap.`, error);
				continue;
			}

			const players = await listAllPlayerForSpecificServer(currentServerID);
			if (players.length === 0) {
				logger.info(`No players to send recap for on server ${currentServerID}.`);
				continue;
			}

			// Define a function to process a specific queue type
			const processQueue = async (queueType: GameQueueType, enabled: boolean) => {
				if (!enabled) return;

				const playersQueueInfo = await listAllPlayerForQueueInfoForSpecificServer(currentServerID, queueType);
				const recapInfo = generatePlayerRecapInfo(players, playersQueueInfo);

				if (recapInfo.length > 0) {
					await sendRecapMessage(channel, recapInfo, queueType, server.lang);
				} else {
					logger.info(`No players with games found for ${GameQueueType[queueType]} on server ${currentServerID}.`);
				}
			};

			// Process all queue types in parallel
			await Promise.all([
				processQueue(GameQueueType.RANKED_SOLO_5x5, true),
				processQueue(GameQueueType.RANKED_FLEX_SR, server.flextoggle),
				processQueue(GameQueueType.RANKED_CLASH, true),
				processQueue(GameQueueType.RANKED_5v5, true),
				processQueue(GameQueueType.RANKED_TFT, server.tfttoggle),
				processQueue(GameQueueType.RANKED_TFT_DOUBLE_UP, server.tfttoggle)
			]);
		}

		logger.info('✅ Daily recap generation finished successfully.');
	} catch (error) {
		logger.error('❌ A fatal error occurred during recap generation:', error);
		throw new AppError(ErrorTypes.DATABASE_ERROR, 'Failed to generate the recap');
	}
};