// End-of-game notifications: pure builders (tested) + senders.
import { type ColorResolvable, EmbedBuilder, type SendableChannels } from 'discord.js';
import type { Account } from '../database/types';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import { getChampionIconUrl, getChampionInfo, getTraitNameResolver, type NameResolver } from '../riot/ddragon';
import { getTeamRankLabelFromPosition } from '../riot/matchStats';
import { type GameTranslations, getTranslations } from '../translation/translation';
import { type GameQueueType, isUnrankedQueue } from './GameQueueType';
import type { GameResult } from './gameProcessors';
import { clampFieldValue, formatRankLine, formatSignedLP, riotIdOf } from './messageFormat';
import { getDurationString } from './util';

// Shared by the League and TFT result messages.
const RESULT_COLORS = {
	win: '#2ECC71',
	loss: '#E74C3C',
	tftFirst: '#FFD700',
	tftTop4: '#1DB954',
} as const satisfies Record<string, ColorResolvable>;

export interface GameResultMessage {
	// Plain-text line: what mobile notifications and the channel list preview show.
	content: string;
	embed: EmbedBuilder;
}

// "**+22 LP** · 🟨 Or II · 62 LP"
const resultDescription = (t: GameTranslations, result: GameResult): string => {
	const lp = result.lpChange === null ? null : `**${formatSignedLP(t, result.lpChange)}**`;
	return [lp, formatRankLine(t, result.rank)].filter(part => part !== null).join(' · ');
};

// The custom messages close the embed, after the stats, one quoted line each:
// at the top they would push the LP line and the stats down.
const addCustomMessageField = (embed: EmbedBuilder, customMessage: string | undefined): void => {
	if (!customMessage) return;
	const quote = customMessage.split('\n').map(line => `> *${line}*`).join('\n');
	embed.addFields({ name: '\u200b', value: clampFieldValue(quote) });
};

// Riot ID as used in third-party profile URLs ("Name-Tag").
const profileSlug = (account: Account): string => `${encodeURIComponent(account.gameName)}-${encodeURIComponent(account.tagLine)}`;
// "EUW1_1234" -> "1234"
const matchNumber = (matchId: string): string => matchId.slice(matchId.indexOf('_') + 1);

const gameSummary = (t: GameTranslations, account: Account, outcome: string, queueType: GameQueueType, result: GameResult): string =>
	t.gameSummary(riotIdOf(account), outcome, t.queueNames[queueType], result.lpChange === null ? null : formatSignedLP(t, result.lpChange));

export interface LeagueMessageAssets {
	// Display name in the server's language (falls back to Riot's championName).
	championName: string;
	thumbnailUrl: string | null;
}

export const buildLeagueGameResultMessage = (account: Account, game: PlayerLeagueGameInfo, result: GameResult, matchId: string, lang: string, assets: LeagueMessageAssets): GameResultMessage => {
	const t = getTranslations(lang);
	const minutes = game.gameDurationSeconds / 60;
	const kdaRatio = (game.kills + game.assists) / Math.max(game.deaths, 1);
	const teamRank = game.teamRankPosition !== null ? ` · ${getTeamRankLabelFromPosition(game.teamRankPosition, lang)}` : '';
	const outcome = game.win ? t.win : t.loss;

	const embed = new EmbedBuilder()
		.setColor(game.win ? RESULT_COLORS.win : RESULT_COLORS.loss)
		.setAuthor({ name: riotIdOf(account), url: `https://dpm.lol/${profileSlug(account)}` })
		.setTitle(`${game.win ? '✅' : '❌'} ${outcome} · ${assets.championName}`)
		.setURL(`https://www.leagueofgraphs.com/match/${account.region.toLowerCase()}/${matchNumber(matchId)}#participant${game.participantNumber}`)
		.setThumbnail(assets.thumbnailUrl)
		// Unranked queues (inhouses): no LP nor rank to show.
		.setDescription(isUnrankedQueue(game.queueType) ? null : resultDescription(t, result))
		.addFields(
			{ name: t.kda, value: `${game.kills}/${game.deaths}/${game.assists} (${kdaRatio.toFixed(2)})`, inline: true },
			{ name: t.score, value: `${game.scoreRating.toFixed(2)}${teamRank}`, inline: true },
			{ name: t.time, value: getDurationString(game.gameDurationSeconds), inline: true },
			{ name: t.csPerMin, value: (game.totalCS / minutes).toFixed(1), inline: true },
			{ name: t.damage, value: `${(game.damage / 1000).toFixed(1)}K (${Math.round(game.damage / minutes)}/min)`, inline: true },
			{ name: t.visionPerMin, value: (game.visionScore / minutes).toFixed(2), inline: true },
		)
		.setFooter({ text: t.queueNames[game.queueType] })
		.setTimestamp(game.gameEndTimestamp);
	addCustomMessageField(embed, game.customMessage);

	return { content: gameSummary(t, account, outcome, game.queueType, result), embed };
};

export const buildTFTGameResultMessage = (account: Account, game: PlayerTFTGameInfo, result: GameResult, matchId: string, lang: string, traitName: NameResolver = raw => raw): GameResultMessage => {
	const t = getTranslations(lang);
	const placement = t.placementLabel(game.placement);
	const color = game.placement === 1 ? RESULT_COLORS.tftFirst : game.placement <= 4 ? RESULT_COLORS.tftTop4 : RESULT_COLORS.loss;

	const embed = new EmbedBuilder()
		.setColor(color)
		.setAuthor({ name: riotIdOf(account), url: `https://lolchess.gg/profile/${account.region.toLowerCase()}/${profileSlug(account)}` })
		.setTitle(`${getPlacementBadge(game.placement)} ${placement}`)
		.setURL(`https://www.leagueofgraphs.com/tft/match/${account.region.toLowerCase()}/${matchNumber(matchId)}`)
		.setThumbnail(game.littleLegendIconUrl || null)
		.setDescription(resultDescription(t, result))
		.addFields(
			{ name: t.level, value: `${game.level}`, inline: true },
			{ name: t.round, value: game.roundEliminated, inline: true },
			{ name: t.time, value: getDurationString(game.gameDurationSeconds), inline: true },
			{ name: t.eliminated, value: `${game.playersEliminated}`, inline: true },
			{ name: t.damage, value: `${game.totalDamageToPlayers}`, inline: true },
			{ name: t.goldLeft, value: `${game.goldLeft} 🪙`, inline: true },
		)
		.setFooter({ text: t.queueNames[game.queueType] })
		.setTimestamp(game.gameEndTimestamp);

	if (game.mainTraits.length > 0) {
		embed.addFields({ name: t.mainTraits, value: `**${game.mainTraits.map(traitName).join(', ')}**` });
	}
	addCustomMessageField(embed, game.customMessage);

	return { content: gameSummary(t, account, placement, game.queueType, result), embed };
};

const sendGameResult = async (channel: SendableChannels, { content, embed }: GameResultMessage): Promise<void> => {
	// Riot IDs are user input: never let them ping anyone.
	await channel.send({ content, embeds: [embed], allowedMentions: { parse: [] } });
};

export const sendLeagueGameResultMessage = async (channel: SendableChannels, account: Account, game: PlayerLeagueGameInfo, result: GameResult, matchId: string, lang: string): Promise<void> => {
	// Cosmetic: without DDragon the message falls back to the match data.
	const champion = await getChampionInfo(game.championId, lang);
	const assets: LeagueMessageAssets = {
		championName: champion?.name ?? game.championName,
		thumbnailUrl: await getChampionIconUrl(champion?.id ?? game.championName),
	};
	await sendGameResult(channel, buildLeagueGameResultMessage(account, game, result, matchId, lang, assets));
};

export const sendTFTGameResultMessage = async (channel: SendableChannels, account: Account, game: PlayerTFTGameInfo, result: GameResult, matchId: string, lang: string): Promise<void> => {
	await sendGameResult(channel, buildTFTGameResultMessage(account, game, result, matchId, lang, await getTraitNameResolver(lang)));
};

const getPlacementBadge = (place: number): string => {
	switch (place) {
		case 1: return "🥇";
		case 2: return "🥈";
		case 3: return "🥉";
		case 4: return "🏅";
		default: return "❌";
	}
};
