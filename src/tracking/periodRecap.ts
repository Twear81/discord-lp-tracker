import { listAccountsOfServer } from '../database/accounts';
import { listLeagueGamesInRange, listTFTGamesInRange } from '../database/games';
import { getServer, listServers } from '../database/servers';
import type { Account } from '../database/types';
import { fetchOutputChannel } from './channels';
import { ALL_LEAGUE_QUEUES, GameQueueType, isQueueEnabledOnServer, isUnrankedQueue, TFT_QUEUES } from './GameQueueType';
import { type PeriodQueueRecap, type PlayerRecapStats } from './periodData';
import { sendMonthlyRecap } from '../presentation/recaps/monthlyRecap';
import { sendYearlyRecap } from '../presentation/recaps/yearlyRecap';
import { calculateLeagueStats, calculateTFTStats, describePeriod, getPeriodRange, getTopEntries, type RecapGame, type RecapPeriod, splitTraits } from './recapStats';
import logger from '../logger/logger';

// Per-player stats of one queue, best LP gain (or most wins without LP) first, and the server's most
// played name (champion / trait) of the queue; players without a game in
// that queue are left out.
const queueRecap = <TGame extends RecapGame & { queueType: string }, TStats extends { totalLPGain: number; wins: number; winrate: number }>(
	players: Account[],
	gamesByPlayer: Map<number, TGame[]>,
	queueType: GameQueueType,
	calculate: (games: TGame[]) => TStats,
	namesOf: (game: TGame) => string[],
) => {
	const played = players
		.map(player => ({ player, games: (gamesByPlayer.get(player.id) ?? []).filter(game => game.queueType === queueType) }))
		.filter(({ games }) => games.length > 0);
	const entries: PlayerRecapStats<TStats>[] = played
		.map(({ player, games }) => ({ player, stats: calculate(games), games }))
		// Without LP (inhouses), the most wins come first.
		.sort((a, b) => isUnrankedQueue(queueType)
			? b.stats.wins - a.stats.wins || b.stats.winrate - a.stats.winrate
			: b.stats.totalLPGain - a.stats.totalLPGain);
	return { queueType, entries, favorite: getTopEntries(played.flatMap(({ games }) => games), namesOf, 1)[0] };
};

const generateRecap = async (period: RecapPeriod, serverId?: string): Promise<void> => {
	const label = describePeriod(period);
	logger.info(`📊 Starting ${period.kind}ly recap generation for ${label}...`);
	const { start, end } = getPeriodRange(period);

	const servers = serverId ? [getServer(serverId)] : listServers();
	for (const server of servers) {
		// One server's failure must not cost the others their recap — except
		// for a manual recap, where the command reports it.
		try {
			const players = listAccountsOfServer(server.id);
			if (players.length === 0) {
				logger.info(`No players to send ${period.kind}ly recap for on server ${server.id}.`);
				continue;
			}

			const channel = await fetchOutputChannel(server);
			if (!channel) continue;

			// Fetch the period's games once per game table for the whole
			// server, then reuse the grouped maps for every queue type.
			const playerIds = players.map(player => player.id);
			const leagueGamesByPlayer = listLeagueGamesInRange(playerIds, start, end);
			const tftGamesByPlayer = listTFTGamesInRange(playerIds, start, end);

			// Flex and TFT follow the server toggles, like the daily recap.
			const recaps: PeriodQueueRecap[] = [
				...ALL_LEAGUE_QUEUES.filter(queue => isQueueEnabledOnServer(server, queue)).map(queueType => ({
					kind: 'league' as const,
					...queueRecap(players, leagueGamesByPlayer, queueType, games => calculateLeagueStats(games, server.lang), game => [game.championName]),
				})),
				...TFT_QUEUES.filter(queue => isQueueEnabledOnServer(server, queue)).map(queueType => ({
					kind: 'tft' as const,
					...queueRecap(players, tftGamesByPlayer, queueType, calculateTFTStats, game => splitTraits(game.mainTraits)),
				})),
			].filter(recap => recap.entries.length > 0);
			if (recaps.length > 0) {
				if (period.kind === 'month') await sendMonthlyRecap(channel, recaps, period, server.lang);
				else await sendYearlyRecap(channel, recaps, period, server.lang);
			}
		} catch (error) {
			if (serverId) throw error;
			logger.error(`❌ ${period.kind}ly recap failed for server ${server.id}:`, error);
		}
	}

	logger.info(`✅ ${period.kind}ly recap generation for ${label} finished.`);
};

// month: 1-12. Without serverId, every server gets the recap.
export const generateMonthlyRecap = (month: number, year: number, serverId?: string): Promise<void> =>
	generateRecap({ kind: 'month', month, year }, serverId);

export const generateYearlyRecap = (year: number, serverId?: string): Promise<void> =>
	generateRecap({ kind: 'year', year }, serverId);
