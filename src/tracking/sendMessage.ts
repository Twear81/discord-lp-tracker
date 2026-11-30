import { type ColorResolvable, EmbedBuilder, type SendableChannels } from 'discord.js';
import type { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import { GameQueueType } from './GameQueueType';
import type { Account, QueueRank, RankValue } from '../database/types';
import type { GameResult } from './gameProcessors';
import { getTeamRankLabelFromPosition } from '../riot/matchStats';
import { calculateLPDifference, getDisplayRank, getDurationString, isKnownTier } from './util';
import logger from '../logger/logger';
import { GameTranslations, getTranslations, rankEmojis } from '../translation/translation';
import type { PlayerRecapStats } from './periodRecap';
import { CommonRecapStats, CountedEntry, LeagueRecapStats, RecapPeriod, TFTRecapStats } from './recapStats';
import { getChampionIconUrl, getChampionInfo } from '../riot/ddragon';
import { EmbedField, paginateFields } from './embedPages';

// One accent color per queue type, shared by the daily/monthly recaps and /leaderboard.
export const QUEUE_COLORS: Record<GameQueueType, ColorResolvable> = {
	[GameQueueType.RANKED_SOLO_5x5]: "#0078D4",
	[GameQueueType.RANKED_FLEX_SR]: "#7247A4",
	[GameQueueType.RANKED_CLASH]: "#E74C3C",
	[GameQueueType.RANKED_5v5]: "#2ECC71",
	[GameQueueType.RANKED_TFT]: "#1DB954",
	[GameQueueType.RANKED_TFT_DOUBLE_UP]: "#FFC72C",
};


const embedHeaderLength = (embed: EmbedBuilder): number =>
	(embed.data.title?.length ?? 0) +
	(embed.data.description?.length ?? 0) +
	(embed.data.footer?.text.length ?? 0) +
	(embed.data.author?.name.length ?? 0);

// Sends one player per field under copies of the header built by
// `makeHeader`, one message per page so each stays within Discord's
// 25-field / 6000-character limits however many players there are.
const sendPagedFieldEmbeds = async (channel: SendableChannels, makeHeader: () => EmbedBuilder, fields: EmbedField[]): Promise<void> => {
	const pages = paginateFields(fields, embedHeaderLength(makeHeader()));
	for (const page of pages) {
		await channel.send({ embeds: [makeHeader().addFields(page).setTimestamp()] });
	}
};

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

// "🟨 Or II · 62 LP", in the server's language.
export const formatRankLine = (t: GameTranslations, rank: RankValue | null): string => {
	if (!rank || !isKnownTier(rank.tier)) return t.unranked;
	const tier = rank.tier.toUpperCase();
	return `${rankEmojis[tier]} ${t.tierNames[tier] ?? tier}${getDisplayRank(tier, rank.rank)} · ${rank.leaguePoints} ${t.league}`;
};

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

const riotIdOf = (account: Account): string => `${account.gameName}#${account.tagLine}`;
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
		.setDescription(resultDescription(t, result))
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

export const buildTFTGameResultMessage = (account: Account, game: PlayerTFTGameInfo, result: GameResult, matchId: string, lang: string): GameResultMessage => {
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
		embed.addFields({ name: t.mainTraits, value: `**${game.mainTraits.join(', ')}**` });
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
	await sendGameResult(channel, buildTFTGameResultMessage(account, game, result, matchId, lang));
};

export const sendRecapMessage = async (channel: SendableChannels, playerRecapInfos: PlayerRecapInfo[], queueType: GameQueueType, lang: string): Promise<void> => {
	if (playerRecapInfos.length === 0) {
		logger.info("No player did a game during this last 24 hours.");
		return;
	}

	const t = getTranslations(lang);

	const queueTitle = t.recapTitles[queueType];
	const recapColor = QUEUE_COLORS[queueType];

	const makeHeader = () => new EmbedBuilder()
		.setTitle(queueTitle)
		.setColor(recapColor);

	const fields: EmbedField[] = playerRecapInfos.map(currentPlayerRecap => {
		const { currentTier, currentRank, dayStartTier, dayStartRank, dayWins, dayLosses, dayStartLP, currentLP } = currentPlayerRecap.queue;
		const { gameName, tagLine } = currentPlayerRecap.account;

		const lpChange = currentPlayerRecap.lpChange;

		const lpEmoji = lpChange > 0 ? '📈' : lpChange < 0 ? '📉' : '➡️';
		const lpChangeText = `${lpChange > 0 ? '+' : ''}${lpChange} ${t.league}`;

		const displayCurrentRank = getDisplayRank(currentTier!, currentRank!);

		const winsLossesLine = `🏆 ${t.wins}: **${dayWins}** | ❌ ${t.losses}: **${dayLosses}**`;
		const startOfDay = dayStartTier !== null && dayStartRank !== null && dayStartLP !== null
			? `${dayStartTier}${getDisplayRank(dayStartTier, dayStartRank)} ${dayStartLP} ${t.league}`
			: t.unranked;
		const rankProgressionLine = `**${startOfDay}** ➡️ **${currentTier}${displayCurrentRank} ${currentLP} ${t.league}**`;

		return {
			name: `${gameName}#${tagLine} - ${lpEmoji} ${lpChangeText}`,
			value: `${winsLossesLine}\n${rankProgressionLine}`,
			inline: false,
		};
	});

	await sendPagedFieldEmbeds(channel, makeHeader, fields);
}

export interface PlayerRecapInfo {
	account: Account;
	queue: QueueRank;
	lpChange: number;
}

// Accounts that played the queue since the last reset and have a current
// rank, best LP change first. The start-of-day rank may be missing
// (placements finished today): the recap then shows "Unranked -> rank" with
// no LP change.
export const generatePlayerRecapInfo = (accounts: Account[], queueRanks: QueueRank[]): PlayerRecapInfo[] => {
	const accountsById = new Map(accounts.map(account => [account.id, account]));
	return queueRanks.flatMap<PlayerRecapInfo>(queue => {
		const account = accountsById.get(queue.accountId);
		const { currentTier, currentRank, currentLP, dayStartTier, dayStartRank, dayStartLP } = queue;
		if (!account || queue.dayWins + queue.dayLosses === 0 || currentTier === null || currentRank === null || currentLP === null) {
			return [];
		}
		const hasStartOfDayRank = dayStartRank !== null && dayStartTier !== null && dayStartLP !== null;
		return [{
			account,
			queue,
			lpChange: hasStartOfDayRank ? calculateLPDifference(dayStartRank, currentRank, dayStartTier, currentTier, dayStartLP, currentLP) : 0,
		}];
	}).sort((a, b) => b.lpChange - a.lpChange);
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

// Discord rejects a field value longer than 1024 characters.
const MAX_FIELD_VALUE_LENGTH = 1024;
const clampFieldValue = (value: string): string =>
	value.length <= MAX_FIELD_VALUE_LENGTH ? value : `${value.slice(0, MAX_FIELD_VALUE_LENGTH - 1)}…`;

const makePeriodRecapHeader = (t: GameTranslations, period: RecapPeriod, queueType: GameQueueType) => () => new EmbedBuilder()
	.setTitle(period.kind === 'month'
		? `${t.monthlyRecapTitles[queueType]} - ${t.monthNames[period.month - 1]} ${period.year}`
		: `${t.yearlyRecapTitles[queueType]} - ${period.year}`)
	.setColor(QUEUE_COLORS[queueType])
	.setDescription(period.kind === 'month' ? t.monthlyStats : t.yearlyStats);

const formatSignedLP = (t: GameTranslations, lp: number): string => `${lp > 0 ? '+' : ''}${lp} ${t.league}`;

const periodRecapFieldName = (t: GameTranslations, player: Account, totalLPGain: number): string => {
	const lpEmoji = totalLPGain > 0 ? '📈' : totalLPGain < 0 ? '📉' : '➡️';
	return `${player.gameName}#${player.tagLine} - ${lpEmoji} ${formatSignedLP(t, totalLPGain)}`;
};

const commonRecapLines = (t: GameTranslations, stats: CommonRecapStats): string[] => {
	const hoursPlayed = Math.floor(stats.totalTimePlayed / 3600);
	const minutesPlayed = Math.floor((stats.totalTimePlayed % 3600) / 60);
	return [
		`🏆 ${t.wins}: **${stats.wins}** | ❌ ${t.losses}: **${stats.losses}**`,
		`🎮 ${t.games}: **${stats.totalGames}** | ${t.time}: **${hoursPlayed}h ${minutesPlayed}min** | 📊 ${t.winrate}: **${stats.winrate.toFixed(1)}%**`,
	];
};

// Extra lines only shown in the yearly recap.
const yearlyHighlightLines = (t: GameTranslations, stats: CommonRecapStats, favorites: { label: string; entries: CountedEntry[] }): string[] => {
	const lines: string[] = [];
	if (stats.peakRank) {
		const { tier, rank, leaguePoints } = stats.peakRank;
		lines.push(`${t.peakRank}: **${tier}${getDisplayRank(tier, rank)} ${leaguePoints} ${t.league}**`);
	}
	lines.push(`${t.winStreak}: **${stats.longestWinStreak}**`);
	if (stats.bestMonth) {
		lines.push(`${t.bestMonth}: **${t.monthNames[stats.bestMonth.month - 1]}** (${formatSignedLP(t, stats.bestMonth.lpGain)})`);
	}
	if (favorites.entries.length > 0) {
		const list = favorites.entries.map(entry => `${entry.name} (${entry.games}, ${entry.winrate.toFixed(0)}%)`).join(', ');
		lines.push(`${favorites.label}: **${list}**`);
	}
	return lines;
};

export const sendLeagueRecapMessage = async (channel: SendableChannels, entries: PlayerRecapStats<LeagueRecapStats>[], period: RecapPeriod, queueType: GameQueueType, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const fields: EmbedField[] = entries.map(({ player, stats }) => {
		const lines = [
			...commonRecapLines(t, stats),
			`⚔️ KDA: **${stats.averageKDA.kills.toFixed(1)}/${stats.averageKDA.deaths.toFixed(1)}/${stats.averageKDA.assists.toFixed(1)}** | 🎯 Score: **${stats.averageScore.toFixed(1)}**`,
			...(stats.averageTeamRankLabel ? [`${t.avgTeamRank}: **${stats.averageTeamRankLabel} (${stats.averageTeamRank?.toFixed(1)})**`] : []),
			`${t.damage}: **${(stats.averageDamage / 1000).toFixed(1)}K/game**`,
			`${t.totalCs}: **${stats.totalCS.toFixed(0)}** (${stats.averageCSPerMin.toFixed(1)}/min)`,
			`${t.pings}: **${stats.totalPing.toFixed(0)}**`,
			`${t.visionPerMin}: **${stats.averageVisionPerMin.toFixed(2)}**`,
			...(period.kind === 'year' ? yearlyHighlightLines(t, stats, { label: t.topChampions, entries: stats.topChampions }) : []),
		];
		return { name: periodRecapFieldName(t, player, stats.totalLPGain), value: clampFieldValue(lines.join('\n')), inline: false };
	});

	await sendPagedFieldEmbeds(channel, makePeriodRecapHeader(t, period, queueType), fields);
};

export const sendTFTRecapMessage = async (channel: SendableChannels, entries: PlayerRecapStats<TFTRecapStats>[], period: RecapPeriod, queueType: GameQueueType, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const fields: EmbedField[] = entries.map(({ player, stats }) => {
		const lines = [
			...commonRecapLines(t, stats),
			`${t.avgPlacement}: **${stats.averagePlacement.toFixed(1)}**`,
			`${t.level}: **${stats.averageLevel.toFixed(1)}**`,
			...(period.kind === 'year'
				? [`${t.firstPlaces}: **${stats.firstPlaces}**`, ...yearlyHighlightLines(t, stats, { label: t.topTraits, entries: stats.topTraits })]
				: []),
		];
		return { name: periodRecapFieldName(t, player, stats.totalLPGain), value: clampFieldValue(lines.join('\n')), inline: false };
	});

	await sendPagedFieldEmbeds(channel, makePeriodRecapHeader(t, period, queueType), fields);
};
