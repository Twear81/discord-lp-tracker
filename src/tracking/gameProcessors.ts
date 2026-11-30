import type { SendableChannels } from 'discord.js';
import { type GameKind, setLastMatchId } from '../database/accounts';
import { transaction } from '../database/db';
import { saveLeagueGame, saveTFTGame } from '../database/games';
import { applyNewRank, getQueueRank, recordDailyResult } from '../database/ranks';
import type { Account, RankValue, ServerInfo } from '../database/types';
import { AppError, ErrorTypes } from '../error/error';
import logger from '../logger/logger';
import { getLeagueGameDetailForCurrentPlayer, getPlayerRankInfo, getRecentLeagueMatchIds, getRecentTFTMatchIds, getTFTGameDetailForCurrentPlayer, getTFTPlayerRankInfo, type PlayerLeagueGameInfo, type PlayerTFTGameInfo } from '../riot';
import { fetchOutputChannel } from './channels';
import { type GameQueueType, isQueueEnabledOnServer, isUnrankedQueue } from './GameQueueType';
import { parseRankEntries, type RankEntry } from './rank';
import { sendLeagueGameResultMessage, sendTFTGameResultMessage } from './gameResultMessage';
import { getLPGainFromSnapshot, getNewMatchIds, isGameDurationValid, isRankUpdatePending, isTimestampInRecapRange, isTooOldToAnnounce, planMatches, type RankSnapshot } from './util';

// What the shared flow needs from a League or TFT game.
interface TrackedGame {
	queueType: GameQueueType;
	gameDurationSeconds: number;
	gameEndTimestamp: number;
	win: boolean;
	customMessage: string | undefined;
}

// An account and the servers that follow it.
export interface TrackedAccount {
	account: Account;
	servers: ServerInfo[];
}

// What the notification shows about the rank: `rank` is null when Riot has
// no rank for the queue (placements), `lpChange` when the gain is unknown
// (placements, or the first ranked game after them).
export interface GameResult {
	rank: RankValue | null;
	lpChange: number | null;
}

type ResultSender<TGame> = (channel: SendableChannels, account: Account, game: TGame, result: GameResult, matchId: string, lang: string) => Promise<void>;

// Everything that differs between League and TFT; the flow itself lives in
// handleNewMatches and processGameType.
interface GameProcessor<TGame extends TrackedGame> {
	kind: GameKind;
	label: 'League' | 'TFT';
	getPuuid(account: Account): string;
	getLastMatchId(account: Account): string | null;
	// Whether any of these servers wants this game at all.
	isWanted(servers: readonly ServerInfo[]): boolean;
	// Newest first.
	getRecentMatchIds(puuid: string, region: string): Promise<string[]>;
	// Throws AppError(UNTRACKED_QUEUE) for matches outside the tracked queues.
	fetchGame(puuid: string, matchId: string, region: string): Promise<TGame>;
	fetchRanks(puuid: string, region: string): Promise<RankEntry[]>;
	saveGame(accountId: number, matchId: string, game: TGame, snapshot: RankSnapshot | null, lpGain: number | null): boolean;
	sendResult: ResultSender<TGame>;
}

export const leagueGameProcessor: GameProcessor<PlayerLeagueGameInfo> = {
	kind: 'league',
	label: 'League',
	getPuuid: (account) => account.puuid,
	getLastMatchId: (account) => account.lastLeagueMatchId,
	// SoloQ, Clash and Ranked 5v5 are always tracked.
	isWanted: () => true,
	// Single API call for the player's recent matches (any type). Their
	// queueId is then checked against the tracked queues in fetchGame.
	getRecentMatchIds: getRecentLeagueMatchIds,
	fetchGame: getLeagueGameDetailForCurrentPlayer,
	fetchRanks: getPlayerRankInfo,
	saveGame: saveLeagueGame,
	sendResult: sendLeagueGameResultMessage,
};

export const tftGameProcessor: GameProcessor<PlayerTFTGameInfo> = {
	kind: 'tft',
	label: 'TFT',
	getPuuid: (account) => account.tftPuuid,
	getLastMatchId: (account) => account.lastTftMatchId,
	// TFT costs Riot requests on its own key: only for accounts a server with
	// tftToggle on follows.
	isWanted: (servers) => servers.some(server => server.tftToggle),
	getRecentMatchIds: getRecentTFTMatchIds,
	fetchGame: getTFTGameDetailForCurrentPlayer,
	fetchRanks: getTFTPlayerRankInfo,
	saveGame: saveTFTGame,
	sendResult: sendTFTGameResultMessage,
};

type FetchedMatch<TGame> =
	| { matchId: string; status: 'tracked'; game: TGame }
	| { matchId: string; status: 'skipped'; reason: string };

// Fetches a new match and classifies it: games outside the tracked queues
// and remakes are only marked as seen. Games of a queue some servers have
// disabled (Flex) are still saved: the toggles only filter what is shown.
async function fetchMatch<TGame extends TrackedGame>(processor: GameProcessor<TGame>, account: Account, matchId: string): Promise<FetchedMatch<TGame>> {
	let game: TGame;
	try {
		game = await processor.fetchGame(processor.getPuuid(account), matchId, account.region);
	} catch (error) {
		if (error instanceof AppError && error.type === ErrorTypes.UNTRACKED_QUEUE) {
			return { matchId, status: 'skipped', reason: 'non-tracked queue' };
		}
		throw error;
	}
	// Remakes / cancelled games (shorter than MIN_GAME_DURATION_SECONDS)
	if (!isGameDurationValid(game.gameDurationSeconds)) {
		return { matchId, status: 'skipped', reason: `remake/cancelled (${game.gameDurationSeconds}s)` };
	}
	return { matchId, status: 'tracked', game };
}

const nameOf = (account: Account): string => `${account.gameName}#${account.tagLine}`;

/**
 * Processes the matches an account played since the last known one, oldest
 * first, moving the last match id forward after each so a failure resumes
 * where it stopped.
 *
 * Riot only exposes the *current* rank, so a rank change can only be
 * attributed to the latest game of each queue in the batch: that one gets the
 * full treatment (rank update, LP gain, notification). Older games of the
 * same queue — only possible after a downtime — are counted and saved for the
 * recaps without LP; the LP gain of the latest game then covers them all, so
 * the monthly / yearly LP totals stay right.
 */
async function handleNewMatches<TGame extends TrackedGame>(processor: GameProcessor<TGame>, tracked: TrackedAccount, newMatchIds: string[], firstRun: boolean): Promise<void> {
	const { account } = tracked;
	const tag = `[${processor.label}]`;
	logger.info(`➡️ ${tag} ${newMatchIds.length} new match(es) for ${nameOf(account)}: ${newMatchIds.join(', ')}.`);

	// A failed fetch ends the batch there: the following matches are retried
	// next cycle, after it.
	const matches: FetchedMatch<TGame>[] = [];
	for (const matchId of newMatchIds) {
		try {
			matches.push(await fetchMatch(processor, account, matchId));
		} catch (error) {
			logger.error(`❌ ${tag} Failed to fetch match ${matchId} for ${nameOf(account)}, retrying next cycle:`, error);
			break;
		}
	}

	const plans = planMatches(matches.map(match => match.status === 'tracked' ? match.game.queueType : null));

	for (const [index, match] of matches.entries()) {
		if (match.status === 'skipped') {
			logger.info(`${tag} Skipping match ${match.matchId} for ${nameOf(account)}: ${match.reason}.`);
			setLastMatchId(account.id, processor.kind, match.matchId);
			continue;
		}

		if (plans[index] === 'catch-up') {
			logger.info(`${tag} Catching up on match ${match.matchId} for ${nameOf(account)} (no LP: a later game of the same queue follows).`);
			transaction(() => {
				if (isTimestampInRecapRange(match.game.gameEndTimestamp)) {
					recordDailyResult(account.id, match.game.queueType, match.game.win);
				}
				processor.saveGame(account.id, match.matchId, match.game, null, null);
				setLastMatchId(account.id, processor.kind, match.matchId);
			});
			continue;
		}

		const done = await handleLatestGame(processor, tracked, match.matchId, match.game, firstRun);
		if (!done) {
			// Rank not updated by Riot yet: stop here so this game and the
			// next ones are processed again, in order, next cycle.
			return;
		}
	}
}

// Returns false when Riot hasn't applied the LP change yet (nothing written).
async function handleLatestGame<TGame extends TrackedGame>(processor: GameProcessor<TGame>, tracked: TrackedAccount, matchId: string, game: TGame, firstRun: boolean): Promise<boolean> {
	const { account } = tracked;
	const tag = `[${processor.label}]`;

	// Unranked queues (inhouses) have no rank to fetch nor to wait for.
	const newRank = isUnrankedQueue(game.queueType)
		? undefined
		: parseRankEntries(await processor.fetchRanks(processor.getPuuid(account), account.region)).get(game.queueType);

	// Riot hasn't applied the LP change yet: write nothing so the next cycle
	// processes this match again. Not on the first run, which only catches
	// up silently.
	if (!firstRun && isRankUpdatePending(getQueueRank(account.id, game.queueType), newRank, game.gameEndTimestamp, Date.now())) {
		logger.info(`${tag} Rank of ${nameOf(account)} not updated by Riot yet for match ${matchId}, retrying next cycle.`);
		return false;
	}

	// Counters, rank, saved game and last match id move together.
	const { lpGain } = transaction(() => {
		if (isTimestampInRecapRange(game.gameEndTimestamp)) {
			recordDailyResult(account.id, game.queueType, game.win);
		}
		if (newRank) {
			applyNewRank(account.id, game.queueType, newRank);
		}
		const after = getQueueRank(account.id, game.queueType);
		// Without a rank from Riot (placements) old* -> current* would be the
		// previous game's change.
		const lpGain = newRank ? getLPGainFromSnapshot(after) : null;
		processor.saveGame(account.id, matchId, game, after, lpGain);
		setLastMatchId(account.id, processor.kind, matchId);
		return { lpGain };
	});
	logger.info(`${tag} Saved match ${matchId} of ${nameOf(account)} (LP ${lpGain ?? 'unknown'}).`);

	if (firstRun) {
		logger.info(`${tag} First run: skipping notification for ${nameOf(account)}.`);
		return true;
	}
	// A game this old isn't news (e.g. TFT re-enabled after a long time): the
	// recaps count it, the channel doesn't need a notification.
	if (isTooOldToAnnounce(game.gameEndTimestamp, Date.now())) {
		logger.info(`${tag} Match ${matchId} of ${nameOf(account)} ended too long ago, not announced.`);
		return true;
	}

	const result: GameResult = { rank: newRank ?? null, lpChange: lpGain };
	for (const server of tracked.servers.filter(server => isQueueEnabledOnServer(server, game.queueType))) {
		// One server's failure (channel deleted, missing permission) must
		// not cost the others their notification.
		try {
			const channel = await fetchOutputChannel(server);
			if (!channel) continue;
			await processor.sendResult(channel, account, game, result, matchId, server.lang);
			logger.info(`✅ ${tag} Match ${matchId} of ${nameOf(account)} announced on server ${server.id}.`);
		} catch (error) {
			logger.error(`❌ ${tag} Failed to announce match ${matchId} of ${nameOf(account)} on server ${server.id}:`, error);
		}
	}
	return true;
}

export async function processGameType<TGame extends TrackedGame>(processor: GameProcessor<TGame>, trackedAccounts: readonly TrackedAccount[], firstRun: boolean): Promise<void> {
	const wanted = trackedAccounts.filter(({ account, servers }) => processor.isWanted(servers) && processor.getPuuid(account));
	logger.info(`ℹ️ Starting ${processor.label} tracking for ${wanted.length} account(s)...`);

	// The match lists go through the rate limiter concurrently; the matches
	// themselves are then processed one account at a time.
	const results = await Promise.all(wanted.map(async tracked => {
		try {
			return { tracked, matchIds: await processor.getRecentMatchIds(processor.getPuuid(tracked.account), tracked.account.region) };
		} catch (error) {
			logger.error(`❌ Failed to fetch ${processor.label} matches for ${nameOf(tracked.account)}:`, error);
			return { tracked, matchIds: [] };
		}
	}));

	for (const { tracked, matchIds } of results) {
		const newMatchIds = getNewMatchIds(matchIds, processor.getLastMatchId(tracked.account));
		if (newMatchIds.length === 0) continue;

		try {
			await handleNewMatches(processor, tracked, newMatchIds, firstRun);
		} catch (error) {
			logger.error(`❌❌ Critical error processing ${processor.label} matches ${newMatchIds.join(', ')} for ${nameOf(tracked.account)}:`, error);
		}
	}
}
