// Sends the end-of-game notifications: fetches the cosmetic assets, builds the
// Components V2 view (src/presentation/notifications) and posts it.
import type { SendableChannels } from 'discord.js';
import type { Account } from '../database/types';
import { buildGroupedLeagueView, buildGroupedTFTView, type GroupedLeagueEntry, type GroupedTFTEntry } from '../presentation/notifications/grouped';
import { buildLeagueMatchView, type LeagueMessageAssets } from '../presentation/notifications/leagueMatch';
import { buildTFTMatchView } from '../presentation/notifications/tftMatch';
import { sendViews } from '../presentation/components/send';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import { getChampionIconUrl, getChampionInfo, getTraitNameResolver } from '../riot/ddragon';
import type { GameResult } from './gameResult';
import type { GameInsights } from './insights';

// Cosmetic: without DDragon the message falls back to the match data.
export const loadLeagueAssets = async (game: PlayerLeagueGameInfo, lang: string): Promise<LeagueMessageAssets> => {
	const champion = await getChampionInfo(game.championId, lang);
	return {
		championName: champion?.name ?? game.championName,
		thumbnailUrl: await getChampionIconUrl(champion?.id ?? game.championName),
	};
};

export const sendLeagueGameResultMessage = async (channel: SendableChannels, account: Account, game: PlayerLeagueGameInfo, result: GameResult, matchId: string, lang: string, insights?: GameInsights): Promise<void> => {
	const assets = await loadLeagueAssets(game, lang);
	await sendViews(channel, [buildLeagueMatchView({ account, game, result, matchId, lang, assets, insights })]);
};

export const sendTFTGameResultMessage = async (channel: SendableChannels, account: Account, game: PlayerTFTGameInfo, result: GameResult, matchId: string, lang: string, insights?: GameInsights): Promise<void> => {
	const traitName = await getTraitNameResolver(lang);
	await sendViews(channel, [buildTFTMatchView({ account, game, result, matchId, lang, traitName, insights })]);
};

// Several tracked players of the same game: one message for all of them.
export interface LeagueGroupEntry { account: Account; game: PlayerLeagueGameInfo; result: GameResult; insights?: GameInsights }
export interface TFTGroupEntry { account: Account; game: PlayerTFTGameInfo; result: GameResult; insights?: GameInsights }

export const sendLeagueGroupMessage = async (channel: SendableChannels, entries: readonly LeagueGroupEntry[], matchId: string, lang: string, progress?: { sent: number }): Promise<void> => {
	const withAssets: GroupedLeagueEntry[] = await Promise.all(entries.map(async entry => ({ ...entry, assets: await loadLeagueAssets(entry.game, lang) })));
	await sendViews(channel, buildGroupedLeagueView(withAssets, matchId, lang), progress);
};

export const sendTFTGroupMessage = async (channel: SendableChannels, entries: readonly TFTGroupEntry[], matchId: string, lang: string, progress?: { sent: number }): Promise<void> => {
	const traitName = await getTraitNameResolver(lang);
	const grouped: GroupedTFTEntry[] = [...entries];
	await sendViews(channel, buildGroupedTFTView(grouped, matchId, lang, traitName), progress);
};
