import type { SendableChannels } from 'discord.js';
import { type GameKind, listAccountsOfServer, setLastMatchId } from '../database/accounts';
import { findServer } from '../database/servers';
import { transaction } from '../database/db';
import { savedMatchEnd, saveLeagueGame, saveTFTGame } from '../database/games';
import { applyNewRank, getQueueRank, recordDailyResult } from '../database/ranks';
import type { Account, RankValue, ServerInfo } from '../database/types';
import { AppError, ErrorTypes } from '../error/error';
import logger from '../logger/logger';
import { getGameDetail, getTFTGameDetail, getLeagueGameDetailForCurrentPlayer, getPlayerRankInfo, getRecentLeagueMatchIds, getRecentTFTMatchIds, getTFTGameDetailForCurrentPlayer, getTFTPlayerRankInfo, type PlayerLeagueGameInfo, type PlayerTFTGameInfo } from '../riot';
import { fetchOutputChannel } from './channels';
import { type GameQueueType, isQueueEnabledOnServer, isUnrankedQueue } from './GameQueueType';
import { parseRankEntries, type RankEntry } from './rank';
import { sendLeagueGameResultMessage, sendLeagueGroupMessage, sendTFTGameResultMessage, sendTFTGroupMessage } from './gameResultMessage';
import { announcementKey, flushAnnouncements, queueAnnouncement } from './announcements';
import type { GameResult } from './gameResult';
import { type GameInsights, loadInsights, NO_INSIGHTS } from './insights';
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

type ResultSender<TGame> = (channel: SendableChannels, account: Account, game: TGame, result: GameResult, matchId: string, lang: string, insights?: GameInsights) => Promise<void>;

// What one player contributes to a (possibly grouped) notification.
interface AnnouncementEntry<TGame> {
	account: Account;
	game: TGame;
	result: GameResult;
	insights?: GameInsights;
}

type GroupSender<TGame> = (channel: SendableChannels, entries: AnnouncementEntry<TGame>[], matchId: string, lang: string, progress: { sent: number }) => Promise<void>;

// State of one tracking cycle of a game type.
interface Cycle {
	// Keys (server, game, match) of players still waiting for Riot's rank
	// update: their teammates' notifications wait for them, briefly.
	waiting: Set<string>;
}

// Everything that differs between League and TFT; the flow itself lives in
// handleNewMatches and processGameType.
interface GameProcessor<TGame extends TrackedGame> {
	kind: GameKind;
	label: 'League' | 'TFT';
	getPuuid(account: Account): string;
	getLastMatchId(account: Account): string | null;
	matchEnd(matchId: string, region: string): Promise<number>;
	// Whether any of these servers wants this game at all.
	isWanted(servers: readonly ServerInfo[]): boolean;
	// Newest first.
	getRecentMatchIds(puuid: string, region: string): Promise<string[]>;
	// Throws AppError(UNTRACKED_QUEUE) for matches outside the tracked queues.
	fetchGame(puuid: string, matchId: string, region: string): Promise<TGame>;
	fetchRanks(puuid: string, region: string): Promise<RankEntry[]>;
	saveGame(accountId: number, matchId: string, game: TGame, snapshot: RankSnapshot | null, lpGain: number | null): boolean;
	sendResult: ResultSender<TGame>;
	// Two or more tracked players in the same game.
	sendGroup: GroupSender<TGame>;
}

export const leagueGameProcessor: GameProcessor<PlayerLeagueGameInfo> = {
	kind: 'league',
	label: 'League',
	getPuuid: (account) => account.puuid,
	getLastMatchId: (account) => account.lastLeagueMatchId,
	matchEnd: async (id, region) => (await getGameDetail(id, region)).info.gameEndTimestamp,
	// SoloQ, Clash and Ranked 5v5 are always tracked.
	isWanted: () => true,
	// Single API call for the player's recent matches (any type). Their
	// queueId is then checked against the tracked queues in fetchGame.
	getRecentMatchIds: getRecentLeagueMatchIds,
	fetchGame: getLeagueGameDetailForCurrentPlayer,
	fetchRanks: getPlayerRankInfo,
	saveGame: saveLeagueGame,
	sendResult: sendLeagueGameResultMessage,
	sendGroup: sendLeagueGroupMessage,
};

export const tftGameProcessor: GameProcessor<PlayerTFTGameInfo> = {
	kind: 'tft',
	label: 'TFT',
	getPuuid: (account) => account.tftPuuid,
	getLastMatchId: (account) => account.lastTftMatchId,
	matchEnd: async (id, region) => (await getTFTGameDetail(id, region)).info.game_datetime,
	// TFT costs Riot requests on its own key: only for accounts a server with
	// tftToggle on follows.
	isWanted: (servers) => servers.some(server => server.tftToggle),
	getRecentMatchIds: getRecentTFTMatchIds,
	fetchGame: getTFTGameDetailForCurrentPlayer,
	fetchRanks: getTFTPlayerRankInfo,
	saveGame: saveTFTGame,
	sendResult: sendTFTGameResultMessage,
	sendGroup: sendTFTGroupMessage,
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
async function handleNewMatches<TGame extends TrackedGame>(processor: GameProcessor<TGame>, tracked: TrackedAccount, newMatchIds: string[], firstRun: boolean, cycle: Cycle): Promise<void> {
	const { account } = tracked;
	const tag = `[${processor.label}]`;
	logger.info(`➡️ ${tag} ${newMatchIds.length} new match(es) for ${nameOf(account)}: ${newMatchIds.join(', ')}.`);

	// A short prefix cannot tell us which game actually earned the current LP.
	// Retry the whole account next cycle if even one detail is unavailable.
	const matches: FetchedMatch<TGame>[] = [];
	for (const matchId of newMatchIds) {
		try {
			matches.push(await fetchMatch(processor, account, matchId));
		} catch (error) {
			logger.error(`❌ ${tag} Failed to fetch match ${matchId} for ${nameOf(account)}, retrying next cycle:`, error);
			return;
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
				if (!processor.saveGame(account.id, match.matchId, match.game, null, null)) {
					throw new Error(`Could not insert match ${match.matchId}`);
				}
				setLastMatchId(account.id, processor.kind, match.matchId);
			});
			continue;
		}

		const done = await handleLatestGame(processor, tracked, match.matchId, match.game, firstRun, cycle);
		if (!done) {
			// Rank not updated by Riot yet: stop here so this game and the
			// next ones are processed again, in order, next cycle.
			return;
		}
	}
}

// Returns false when Riot hasn't applied the LP change yet (nothing written).
async function handleLatestGame<TGame extends TrackedGame>(processor: GameProcessor<TGame>, tracked: TrackedAccount, matchId: string, game: TGame, firstRun: boolean, cycle: Cycle): Promise<boolean> {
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
		// Teammates already announced wait for this player, briefly.
		for (const server of tracked.servers.filter(server => isQueueEnabledOnServer(server, game.queueType))) {
			cycle.waiting.add(announcementKey(server.id, processor.kind, matchId));
		}
		return false;
	}

	// Counters, rank, saved game and last match id move together.
	const { lpGain, previousRank } = transaction(() => {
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
		if (!processor.saveGame(account.id, matchId, game, after, lpGain)) {
			throw new Error(`Could not insert match ${matchId}`);
		}
		setLastMatchId(account.id, processor.kind, matchId);
		const previousRank: RankValue | null = newRank && after.oldTier != null && after.oldRank != null && after.oldLP != null
			? { tier: after.oldTier, rank: after.oldRank, leaguePoints: after.oldLP } : null;
		return { lpGain, previousRank };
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

	const result: GameResult = { rank: newRank ?? null, previousRank, lpChange: lpGain };
	// Remarkable? (cosmetic: a failure must not cost the notification)
	let insights: GameInsights = NO_INSIGHTS;
	try {
		insights = loadInsights(processor.kind, account.id, game.queueType, matchId, newRank ?? null);
	} catch (error) {
		logger.warn(`${tag} Could not compute the records of ${nameOf(account)}:`, error);
	}
	const entry: AnnouncementEntry<TGame> = { account, game, result, insights };
	for (const server of tracked.servers.filter(server => isQueueEnabledOnServer(server, game.queueType))) {
		// Sent at the end of the cycle, once the players of the same game on
		// this server are known (see flushAnnouncements).
		const progress = { sent: 0 };
		let layout: string | undefined;
		queueAnnouncement(processor.kind, server, matchId, account.id, game.gameEndTimestamp, entry, async entries => {
			const current = findServer(server.id);
			if (!current || !isQueueEnabledOnServer(current, game.queueType)) return;
			const subscribed = new Set(listAccountsOfServer(server.id).map(player => player.puuid));
			const active = entries.filter(item => subscribed.has(item.account.puuid));
			if (!active.length) return;
			const key = JSON.stringify([current.channelId, current.lang, active.map(item => item.account.puuid)]);
			if (progress.sent && layout !== key) return; // Cannot safely resume a different set of pages.
			layout = key;
			const channel = await fetchOutputChannel(current);
			if (!channel) throw new Error(`Channel ${current.channelId} unavailable`);
			if (active.length === 1) {
				const single = active[0];
				await processor.sendResult(channel, single.account, single.game, single.result, matchId, current.lang, single.insights);
			} else {
				await processor.sendGroup(channel, active, matchId, current.lang, progress);
			}
		});
	}
	return true;
}

// A missing cursor can mean a stale replica OR more new games than fit
// in the history. Compare timestamps only in that case. The baseline at
// subscription and skipped queues have no saved row, so use Riot's detail.
async function unseenMatches<TGame extends TrackedGame>(processor: GameProcessor<TGame>, account: Account, ids: string[]): Promise<string[]> {
	const cursor = processor.getLastMatchId(account);
	const candidates = getNewMatchIds([...new Set(ids)], cursor);
	const savedEnd = (id: string) => savedMatchEnd(processor.kind, account.id, id);
	if (!candidates.length || savedEnd(ids[0]) !== undefined) return [];
	const unseen = candidates.filter(id => savedEnd(id) === undefined);
	if (!cursor || ids.includes(cursor)) return unseen;

	const cutoff = savedEnd(cursor) ?? await processor.matchEnd(cursor, account.region);
	const newer: string[] = [];
	for (const id of unseen) {
		const end = await processor.matchEnd(id, account.region);
		if (!Number.isFinite(end) || !Number.isFinite(cutoff)) throw new Error('Missing match timestamp');
		if (end > cutoff) newer.push(id);
	}
	return newer;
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

	const cycle: Cycle = { waiting: new Set() };
	for (const { tracked, matchIds } of results) {
		try {
			const newMatchIds = await unseenMatches(processor, tracked.account, matchIds);
			if (!newMatchIds.length) continue;
			await handleNewMatches(processor, tracked, newMatchIds, firstRun, cycle);
		} catch (error) {
			logger.error(`❌❌ Critical error processing ${processor.label} matches ${matchIds.join(', ')} for ${nameOf(tracked.account)}:`, error);
		}
	}
	await flushAnnouncements(processor.kind, cycle.waiting);
}
