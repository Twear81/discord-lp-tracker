// What /leaderboard shows: reads the database (and DDragon for the profile's
// names and portraits) and builds the Components V2 message of each screen.
import { listAccountsOfServer } from '../database/accounts';
import { listLeagueGamesInRange, listTFTGamesInRange } from '../database/games';
import { getQueueRank, listQueueRanksOfServer } from '../database/ranks';
import { getServer } from '../database/servers';
import type { Account, ServerInfo } from '../database/types';
import { GameQueueType, isQueueEnabledOnServer, isTftQueue, isUnrankedQueue } from '../tracking/GameQueueType';
import { buildLeaderboard, buildProfile, clampPage, type LeaderboardEntry, windowStart } from '../tracking/leaderboardData';
import type { RecapGame } from '../tracking/recapStats';
import { getTranslations } from '../translation/translation';
import { QUEUE_COLORS } from '../presentation/colors';
import type { MessageView } from '../presentation/components/v2';
import { renderLpChart } from '../presentation/images/lpChart';
import { buildEmptyLeaderboardView, buildLeaderboardView } from '../presentation/leaderboard/leaderboardView';
import { buildProfileView } from '../presentation/leaderboard/profileView';
import { getChampionIconUrl, getChampionNameResolver, getTraitNameResolver } from '../riot/ddragon';

// SoloQ first: it is the default screen.
const BOARD_QUEUES: readonly GameQueueType[] = [
	GameQueueType.RANKED_SOLO_5x5,
	GameQueueType.RANKED_FLEX_SR,
	GameQueueType.RANKED_CLASH,
	GameQueueType.RANKED_5v5,
	GameQueueType.RANKED_TFT,
	GameQueueType.RANKED_TFT_DOUBLE_UP,
];

type GameRows = Map<number, Array<RecapGame & { queueType: string }>>;

interface Board {
	server: ServerInfo;
	accounts: Account[];
	// Queues with at least one ranked player.
	boards: Map<GameQueueType, LeaderboardEntry[]>;
}

const loadBoard = (serverId: string, now: Date): Board => {
	const server = getServer(serverId);
	const accounts = listAccountsOfServer(serverId);
	const ids = accounts.map(account => account.id);
	const start = windowStart(now);
	const leagueGames: GameRows = listLeagueGamesInRange(ids, start, now);
	const tftGames: GameRows = listTFTGamesInRange(ids, start, now);
	const boards = new Map<GameQueueType, LeaderboardEntry[]>();
	for (const queueType of BOARD_QUEUES.filter(queue => isQueueEnabledOnServer(server, queue))) {
		const entries = buildLeaderboard(accounts, listQueueRanksOfServer(serverId, queueType), isTftQueue(queueType) ? tftGames : leagueGames, queueType);
		if (entries.length > 0) boards.set(queueType, entries);
	}
	return { server, accounts, boards };
};

// The leaderboard of `queueType` (the first queue with players when it has
// none or is not given) at `page`.
export const leaderboardScreen = (serverId: string, queueType: GameQueueType | undefined, page: number, now = new Date()): MessageView => {
	const { server, boards } = loadBoard(serverId, now);
	const queues = [...boards.keys()];
	const selected = queueType !== undefined && boards.has(queueType) ? queueType : queues[0];
	if (selected === undefined) return buildEmptyLeaderboardView(server.lang);
	return buildLeaderboardView({ queueType: selected, entries: boards.get(selected)!, page, queues, lang: server.lang });
};

// The profile of one of the server's players; the leaderboard again when the
// player is not (or no longer) one of them, or the queue is not a ranked one.
export const profileScreen = async (serverId: string, queueType: GameQueueType, accountId: number, page: number, now = new Date()): Promise<MessageView> => {
	const { server, accounts, boards } = loadBoard(serverId, now);
	const account = accounts.find(candidate => candidate.id === accountId);
	if (!account || isUnrankedQueue(queueType) || !boards.get(queueType)?.some(entry => entry.account.id === accountId)) {
		return leaderboardScreen(serverId, queueType, page, now);
	}

	const t = getTranslations(server.lang);
	const start = windowStart(now);
	const tft = isTftQueue(queueType);
	const rows = (tft ? listTFTGamesInRange([account.id], start, now) : listLeagueGamesInRange([account.id], start, now)).get(account.id) ?? [];
	const games = rows.filter(game => game.queueType === queueType);
	const profile = buildProfile(account, queueType, getQueueRank(account.id, queueType), games, server.lang);

	const favoriteRaw = profile.favorite?.name;
	const [favoriteName, favoriteIconUrl, chart] = await Promise.all([
		favoriteRaw ? (tft ? getTraitNameResolver(server.lang) : getChampionNameResolver(server.lang)).then(resolve => resolve(favoriteRaw)) : null,
		favoriteRaw && !tft ? getChampionIconUrl(favoriteRaw) : null,
		renderLpChart({
			segments: profile.segments,
			from: start.getTime(),
			to: now.getTime(),
			accent: QUEUE_COLORS[queueType],
			tierName: tier => t.tierNames[tier] ?? tier,
			locale: t.recap.locale,
		}),
	]);
	return buildProfileView({ profile, page: clampPage(page, boards.get(queueType)!.length), lang: server.lang, assets: { favoriteName, favoriteIconUrl, chart } });
};
