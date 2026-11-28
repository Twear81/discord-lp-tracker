import { TextChannel } from 'discord.js';
import { getAllServer, getServer, listAllPlayerForSpecificServer, getLeagueGamesForPlayersInRange, getTFTGamesForPlayersInRange, PlayerInfo } from '../database/databaseHelper';
import { GameQueueType } from './GameQueueType';
import { client } from '../client';
import { sendLeagueRecapMessage, sendTFTRecapMessage } from './sendMessage';
import { calculateLeagueStats, calculateTFTStats, describePeriod, getPeriodRange, LeagueRecapStats, RecapPeriod, TFTRecapStats } from './recapStats';
import logger from '../logger/logger';

export interface PlayerRecapStats<TStats> {
	player: PlayerInfo;
	stats: TStats;
}

const LEAGUE_QUEUES = [GameQueueType.RANKED_SOLO_5x5, GameQueueType.RANKED_FLEX_SR, GameQueueType.RANKED_CLASH, GameQueueType.RANKED_5v5] as const;
const TFT_QUEUES = [GameQueueType.RANKED_TFT, GameQueueType.RANKED_TFT_DOUBLE_UP] as const;

// Per-player stats of one queue, best LP gain first; players without a game
// in that queue are left out.
const statsByPlayer = <TGame extends { queueType: string }, TStats extends { totalLPGain: number }>(
	players: PlayerInfo[],
	gamesByPlayer: Map<number, TGame[]>,
	queueType: GameQueueType,
	calculate: (games: TGame[]) => TStats,
): PlayerRecapStats<TStats>[] => players
	.map(player => ({ player, games: (gamesByPlayer.get(player.id) ?? []).filter(game => game.queueType === queueType) }))
	.filter(({ games }) => games.length > 0)
	.map(({ player, games }) => ({ player, stats: calculate(games) }))
	.sort((a, b) => b.stats.totalLPGain - a.stats.totalLPGain);

const generateRecap = async (period: RecapPeriod, serverId?: string): Promise<void> => {
	const label = describePeriod(period);
	logger.info(`📊 Starting ${period.kind}ly recap generation for ${label}...`);
	const { start, end } = getPeriodRange(period);

	try {
		const servers = serverId ? [await getServer(serverId)] : await getAllServer();

		for (const server of servers) {
			const currentServerID = server.serverid;

			// channels.fetch() throws (Unknown Channel) instead of returning null
			// when the channel was deleted — catch and skip this server only,
			// otherwise the remaining servers would lose their recap too.
			let channel: TextChannel;
			try {
				channel = await client.channels.fetch(server.channelid) as TextChannel;
			} catch (error) {
				logger.error(`❌ Failed to find channel with ID ${server.channelid} for server ${currentServerID}. Skipping ${period.kind}ly recap.`, error);
				continue;
			}

			const players = await listAllPlayerForSpecificServer(currentServerID);
			if (players.length === 0) {
				logger.info(`No players to send ${period.kind}ly recap for on server ${currentServerID}.`);
				continue;
			}

			// Fetch the period's games once per game table for the whole
			// server, then reuse the grouped maps for every queue type.
			const playerIds = players.map(player => player.id);
			const [leagueGamesByPlayer, tftGamesByPlayer] = await Promise.all([
				getLeagueGamesForPlayersInRange(playerIds, start, end),
				getTFTGamesForPlayersInRange(playerIds, start, end),
			]);

			for (const queueType of LEAGUE_QUEUES) {
				const entries: PlayerRecapStats<LeagueRecapStats>[] = statsByPlayer(players, leagueGamesByPlayer, queueType, games => calculateLeagueStats(games, server.lang));
				if (entries.length === 0) {
					logger.info(`No League games found for ${queueType} in ${label} on server ${currentServerID}.`);
					continue;
				}
				await sendLeagueRecapMessage(channel, entries, period, queueType, server.lang);
			}
			for (const queueType of TFT_QUEUES) {
				const entries: PlayerRecapStats<TFTRecapStats>[] = statsByPlayer(players, tftGamesByPlayer, queueType, calculateTFTStats);
				if (entries.length === 0) {
					logger.info(`No TFT games found for ${queueType} in ${label} on server ${currentServerID}.`);
					continue;
				}
				await sendTFTRecapMessage(channel, entries, period, queueType, server.lang);
			}
		}

		logger.info(`✅ ${period.kind}ly recap generation for ${label} finished successfully.`);
	} catch (error) {
		logger.error(`❌ A fatal error occurred during ${period.kind}ly recap generation:`, error);
		throw error;
	}
};

// month: 1-12. Without serverId, every server gets the recap.
export const generateMonthlyRecap = (month: number, year: number, serverId?: string): Promise<void> =>
	generateRecap({ kind: 'month', month, year }, serverId);

export const generateYearlyRecap = (year: number, serverId?: string): Promise<void> =>
	generateRecap({ kind: 'year', year }, serverId);
