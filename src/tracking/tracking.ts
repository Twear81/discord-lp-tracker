import { listAccountsOfServer, listTrackedAccounts, updateAccountName } from '../database/accounts';
import { getQueueRank, initializeRank, listQueueRanksOfServer, rebuildDailyResults, resetDailyStats, setDayStartSnapshot } from '../database/ranks';
import { listServers, listServersByAccount } from '../database/servers';
import { listLeagueGamesInRange, listTFTGamesInRange } from '../database/games';
import type { RankValue } from '../database/types';
import logger from '../logger/logger';
import { getAccountByPUUID, getPlayerRankInfo, getTFTPlayerRankInfo } from '../riot';
import { fetchOutputChannel } from './channels';
import { GameQueueType, isQueueEnabledOnServer, LEAGUE_QUEUES, TFT_QUEUES } from './GameQueueType';
import { leagueGameProcessor, processGameType, tftGameProcessor, type TrackedAccount } from './gameProcessors';
import { parseRankEntries, type RankEntry } from './rank';
import { type DailyQueueRecap, generateDailyPlayerRecaps, isTFTQueue } from './dailyData';
import { sendDailyRecap } from '../presentation/recaps/dailyRecap';
import { getEndingRecapRangeStart, getRecapRangeStart, isTimestampInRecapRange } from './util';

const listTracked = (): TrackedAccount[] => {
	const serversByAccount = listServersByAccount();
	return listTrackedAccounts().map(account => ({ account, servers: serversByAccount.get(account.id) ?? [] }));
};

// Each followed account is tracked once per cycle, whatever the number of
// servers following it; its new games are announced on each of them.
export const trackPlayers = async (firstRun: boolean): Promise<void> => {
	logger.info(`🚀 Starting player tracking cycle. First run: ${firstRun}`);
	const tracked = listTracked();
	// League and TFT use different Riot keys (and rate limiters).
	await Promise.all([
		processGameType(leagueGameProcessor, tracked, firstRun),
		processGameType(tftGameProcessor, tracked, firstRun),
	]);
	logger.info('✅ Player tracking cycle finished.');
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
 * no rank at all yet. Also picks up Riot ID changes.
 */
export const initLastDayInfo = async (haveToResetLastDay: boolean): Promise<void> => {
	logger.info('🔄 Starting initLastDayInfo cycle...');
	if (haveToResetLastDay) {
		logger.info(`✅ Daily stats reset on ${resetDailyStats()} queue row(s).`);
	}

	rebuildDailyResults(getRecapRangeStart(new Date()));
	const tracked = listTracked();
	// A failure on one account must not abort the rest.
	const results = await Promise.allSettled(tracked.map(async ({ account, servers }) => {
		const wantsTft = tftGameProcessor.isWanted(servers);
		// Independent Riot calls; each may fail on its own without preventing
		// the snapshot of what the bot already knows.
		const [riotAccount, leagueRanks, tftRanks] = await Promise.allSettled([
			getAccountByPUUID(account.puuid, account.region),
			getPlayerRankInfo(account.puuid, account.region),
			// No server shows TFT: spare the request, snapshot the stored ranks.
			wantsTft ? getTFTPlayerRankInfo(account.tftPuuid, account.region) : Promise.reject(new Error('TFT not tracked')),
		]);

		if (riotAccount.status === 'fulfilled') {
			const { gameName, tagLine } = riotAccount.value;
			if (gameName && tagLine && (gameName !== account.gameName || tagLine !== account.tagLine)) {
				logger.info(`✏️ Riot ID changed: ${account.gameName}#${account.tagLine} -> ${gameName}#${tagLine}`);
				updateAccountName(account.id, gameName, tagLine);
			}
		}

		const now = Date.now();
		const groups: Array<{ queues: readonly GameQueueType[]; ranks: PromiseSettledResult<RankEntry[]> }> = [
			{ queues: LEAGUE_QUEUES, ranks: leagueRanks },
			{ queues: TFT_QUEUES, ranks: tftRanks },
		];
		for (const { queues, ranks } of groups) {
			if (ranks.status === 'rejected' && (wantsTft || queues === LEAGUE_QUEUES)) {
				logger.warn(`⚠️ Could not fetch ranks for ${account.gameName}#${account.tagLine}, using the stored ones.`, ranks.reason);
			}
			const fetched = ranks.status === 'fulfilled' ? parseRankEntries(ranks.value) : new Map<GameQueueType, RankValue>();

			for (const queueType of queues) {
				const row = getQueueRank(account.id, queueType);
				const fetchedRank = fetched.get(queueType);

				if (row.currentTier == null && fetchedRank) {
					initializeRank(account.id, queueType, fetchedRank, now);
					continue;
				}

				if (row.dayStartAt != null && isTimestampInRecapRange(row.dayStartAt)) continue;

				if (haveToResetLastDay || ranks.status === 'rejected') {
					const stored = row.currentTier != null && row.currentRank != null && row.currentLP != null
						? { tier: row.currentTier, rank: row.currentRank, leaguePoints: row.currentLP }
						: null;
					setDayStartSnapshot(account.id, queueType, stored, now);
				} else {
					setDayStartSnapshot(account.id, queueType, fetchedRank ?? null, now);
				}
			}
		}
	}));

	for (const [index, result] of results.entries()) {
		if (result.status === 'rejected') {
			const { account } = tracked[index];
			logger.error(`❌ initLastDayInfo failed for ${account.gameName}#${account.tagLine}:`, result.reason);
		}
	}
	logger.info('✅ initLastDayInfo cycle finished.');
};

const DAILY_RECAP_QUEUES: readonly GameQueueType[] = [
	GameQueueType.RANKED_SOLO_5x5,
	GameQueueType.RANKED_FLEX_SR,
	GameQueueType.RANKED_CLASH,
	GameQueueType.RANKED_5v5,
	GameQueueType.RANKED_TFT,
	GameQueueType.RANKED_TFT_DOUBLE_UP,
	GameQueueType.INHOUSE,
];

export const generateRecapOfTheDay = async (): Promise<void> => {
	logger.info('📝 Starting daily recap generation...');
	const now = new Date();
	// The recap covers the day that started at the previous reset.
	const day = getEndingRecapRangeStart(now);
	const end = getRecapRangeStart(now);
	for (const server of listServers()) {
		// One server's failure must not cost the others their recap.
		try {
			const accounts = listAccountsOfServer(server.id);
			if (accounts.length === 0) continue;

			// The day's games, fetched once per table for every queue.
			const accountIds = accounts.map(account => account.id);
			const leagueGames = listLeagueGamesInRange(accountIds, day, end);
			const tftGames = listTFTGamesInRange(accountIds, day, end);
			const recaps: DailyQueueRecap[] = DAILY_RECAP_QUEUES
				.filter(queue => isQueueEnabledOnServer(server, queue))
				.map(queueType => {
					// The cron may have waited for a tracking cycle across the cutoff.
					// Count the same closed interval as the cards, even in that case.
					const games = isTFTQueue(queueType) ? tftGames : leagueGames;
					const ranks = listQueueRanksOfServer(server.id, queueType).map(rank => {
						const played = (games.get(rank.accountId) ?? []).filter(game => game.queueType === queueType);
						const dayWins = played.filter(game => game.win).length;
						return { ...rank, dayWins, dayLosses: played.length - dayWins };
					});
					return {
						queueType,
						players: isTFTQueue(queueType)
							? generateDailyPlayerRecaps(accounts, ranks, tftGames)
							: generateDailyPlayerRecaps(accounts, ranks, leagueGames),
					};
				})
				.filter(recap => recap.players.length > 0);
			if (recaps.length === 0) continue;

			const channel = await fetchOutputChannel(server);
			if (!channel) continue;
			await sendDailyRecap(channel, recaps, day, server.lang);
		} catch (error) {
			logger.error(`❌ Daily recap failed for server ${server.id}:`, error);
		}
	}
	logger.info('✅ Daily recap generation finished.');
};
